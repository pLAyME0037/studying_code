import { NextResponse } from "next/server";
import { getSessionUser } from "@/app/lib/auth";
import { db } from "@/app/lib/db";
import {
  applyBatchRows,
  esc,
  loadBatch,
  validateStockCsv,
  type CsvReject,
} from "@/app/lib/stock-import";

// POST /pos/stocks/import/apply - the CHECKER step (webc_pos
// serve_pos_stocks_import_apply). One transaction:
//   1. flip pending -> applied with the atomic SoD guard FIRST
//      (status='pending' AND maker_id <> checker);
//   2. apply the re-validated rows (ledger row per movement);
//   3. stamp applied/unchanged counts.
// Any failure rolls the whole transaction back (batch stays pending).
function resultPage(
  status: number,
  msg: string,
  rejects: CsvReject[] = [],
): NextResponse {
  const rows = rejects
    .map(
      (e) =>
        `<tr data-csv-reject="${e.line}"><td>${e.line}</td><td>${esc(e.msg)}</td></tr>`,
    )
    .join("");
  const html =
    `<!doctype html><html><head><meta charset="utf-8"><title>Import stock CSV</title></head>` +
    `<body style="font-family:system-ui;padding:24px;max-width:920px;margin:0 auto">` +
    `<div style="color:#b91c1c;font-weight:600;margin-bottom:10px">${esc(msg)}</div>` +
    (rows
      ? `<table border="1" cellpadding="4" style="border-collapse:collapse;font-size:14px;margin-bottom:12px"><thead><tr><th>Line</th><th>Reason</th></tr></thead><tbody>${rows}</tbody></table>`
      : "") +
    `<p><a href="/pos/stocks">Back to stocks</a> · <a href="/pos/stocks/provenance">Audit trail</a></p>` +
    `</body></html>`;
  return new NextResponse(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) return resultPage(401, "Unauthorized");

  const form = await request.formData();
  const raw = form.get("batch");
  const id = typeof raw === "string" ? raw : "";
  if (!id) return resultPage(400, "Missing batch id (field `batch`).");

  const b = loadBatch(id);
  if (!b) return resultPage(404, "Batch not found");

  if (b.status !== "pending") {
    return resultPage(
      400,
      "This batch is no longer pending - it was already processed.",
    );
  }
  if (user.id === b.maker_id) {
    return resultPage(
      403,
      "Maker cannot approve their own import - separation of duties needs a " +
        "second user (SD.STOCK.ADJUST).",
    );
  }

  // Re-validate the frozen payload in the maker's staging context.
  const check = validateStockCsv(b.file_text, b.maker_org);
  if (check.fatal || check.rows.length === 0) {
    return resultPage(
      400,
      check.fatal ?? "No clean rows left - the data changed since this batch was staged.",
      check.errors,
    );
  }

  db.exec("BEGIN IMMEDIATE");
  try {
    const flip = db
      .prepare(
        "UPDATE import_batches SET status = 'applied', checker_id = ?, " +
          "checked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), " +
          "applied_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
          "WHERE id = ? AND status = 'pending' AND maker_id <> ?;",
      )
      .run(user.id, id, user.id);
    if (Number(flip.changes) !== 1) {
      db.exec("ROLLBACK");
      return resultPage(
        400,
        "This batch was already processed by another checker - nothing was applied twice.",
      );
    }

    const res = applyBatchRows(b, check, id);
    if (res.error) {
      db.exec("ROLLBACK");
      return resultPage(
        500,
        "The batch failed part-way through and was rolled back - no rows were applied: " +
          res.error,
        check.errors,
      );
    }

    db.prepare(
      "UPDATE import_batches SET applied_rows = ?, unchanged_rows = ? WHERE id = ?;",
    ).run(res.applied, res.unchanged, id);
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* already rolled back */
    }
    return resultPage(
      500,
      "Could not commit the batch - it was rolled back: " +
        (e instanceof Error ? e.message : "unknown error"),
    );
  }

  return new NextResponse(null, {
    status: 303,
    headers: {
      Location: `/pos/stocks/import/receipt?batch=${encodeURIComponent(id)}`,
    },
  });
}
