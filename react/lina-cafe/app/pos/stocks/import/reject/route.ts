import { NextResponse } from "next/server";
import { getSessionUser } from "@/app/lib/auth";
import { db } from "@/app/lib/db";
import { esc, loadBatch } from "@/app/lib/stock-import";

// POST /pos/stocks/import/reject - the checker declines the batch. Single
// guarded UPDATE (atomic SoD transition), then redirect to the receipt.
function resultPage(status: number, msg: string): NextResponse {
  const html =
    `<!doctype html><html><head><meta charset="utf-8"><title>Reject import batch</title></head>` +
    `<body style="font-family:system-ui;padding:24px;max-width:920px;margin:0 auto">` +
    `<div style="color:#b91c1c;font-weight:600;margin-bottom:10px">${esc(msg)}</div>` +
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
      "Maker cannot reject their own import - separation of duties needs a second user.",
    );
  }

  try {
    const upd = db
      .prepare(
        "UPDATE import_batches SET status = 'rejected', checker_id = ?, " +
          "checked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
          "WHERE id = ? AND status = 'pending' AND maker_id <> ?;",
      )
      .run(user.id, id, user.id);
    if (Number(upd.changes) !== 1) {
      return resultPage(
        400,
        "This batch was already processed by another checker.",
      );
    }
  } catch (e) {
    return resultPage(
      500,
      e instanceof Error ? e.message : "Could not reject the batch",
    );
  }

  return new NextResponse(null, {
    status: 303,
    headers: {
      Location: `/pos/stocks/import/receipt?batch=${encodeURIComponent(id)}`,
    },
  });
}
