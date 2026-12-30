import { NextResponse, connection } from "next/server";
import { getSessionUser } from "@/app/lib/auth";
import { db } from "@/app/lib/db";
import {
  esc,
  loadBatch,
  stageBatch,
  validateStockCsv,
} from "@/app/lib/stock-import";

// POST /pos/stocks/import — maker step: validate + stage only.
export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const form = await request.formData();
  const file = form.get("csv");
  if (!(file instanceof File) || file.size === 0) {
    return new NextResponse("No CSV supplied - choose a file (field `csv`).", {
      status: 400,
    });
  }
  const text = await file.text();
  const check = validateStockCsv(text, user.org_unit_id ?? "");
  if (check.fatal || check.rows.length === 0) {
    const rejects = check.errors
      .map(
        (e) =>
          `<tr data-csv-reject="${e.line}"><td>${e.line}</td><td>${esc(e.msg)}</td></tr>`,
      )
      .join("");
    return new NextResponse(
      `<!doctype html><html><head><meta charset="utf-8"><title>Import stock CSV</title></head>` +
        `<body style="font-family:system-ui;padding:24px">` +
        `<div style="color:#b91c1c;font-weight:600;margin-bottom:8px">${esc(check.fatal ?? "No clean rows - nothing was staged.")}</div>` +
        (rejects
          ? `<table border="1" cellpadding="4" style="border-collapse:collapse;font-size:14px"><thead><tr><th>Line</th><th>Reason</th></tr></thead><tbody>${rejects}</tbody></table>`
          : "") +
        `<p><a href="/pos/stocks">Back to stocks</a></p></body></html>`,
      { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }
  const id = stageBatch({
    fileName: file.name || null,
    text,
    makerId: user.id,
    makerOrg: user.org_unit_id ?? "",
    check,
  });
  return new NextResponse(null, {
    status: 303,
    headers: { Location: `/pos/stocks/import?batch=${encodeURIComponent(id)}` },
  });
}

// GET /pos/stocks/import?batch=<id> — validation preview + approve/reject.
export async function GET(request: Request) {
  await connection();
  const user = await getSessionUser();
  const url = new URL(request.url);
  const id = url.searchParams.get("batch") ?? "";
  if (!id) {
    return new NextResponse("Missing batch id (?batch=)", { status: 400 });
  }
  const b = loadBatch(id);
  if (!b) {
    return new NextResponse("Batch not found", { status: 404 });
  }
  const mine = user?.id === b.maker_id;
  const pending = b.status === "pending";
  const rejectRows = (b.reject_report || "")
    .split("\n")
    .filter(Boolean)
    .map((ln) => {
      const [line, ...msg] = ln.split("\t");
      return `<tr data-csv-reject="${esc(line)}"><td>${esc(line)}</td><td>${esc(msg.join("\t"))}</td></tr>`;
    })
    .join("");
  const banner = pending
    ? `<div style="background:#a16207;color:#fff;padding:8px 12px;font-weight:600;margin-bottom:12px">Staged - waiting for a checker.</div>`
    : b.status === "applied"
      ? `<div style="background:#15803d;color:#fff;padding:8px 12px;font-weight:600;margin-bottom:12px">Applied by ${esc(b.checker_name)} at ${esc(b.applied_at)}.</div>`
      : `<div style="background:#b91c1c;color:#fff;padding:8px 12px;font-weight:600;margin-bottom:12px">Rejected by ${esc(b.checker_name)} at ${esc(b.checked_at)} - nothing was applied.</div>`;
  const actions =
    pending && !mine
      ? `<div style="display:flex;gap:8px;margin:12px 0">` +
        `<form method="POST" action="/pos/stocks/import/apply"><input type="hidden" name="batch" value="${esc(b.id)}"><button type="submit">Approve &amp; apply</button></form>` +
        `<form method="POST" action="/pos/stocks/import/reject"><input type="hidden" name="batch" value="${esc(b.id)}"><button type="submit">Reject</button></form></div>`
      : pending
        ? `<p>You staged this batch - a second user with stock permission must approve it (maker cannot check their own import).</p>`
        : `<p><a href="/pos/stocks/import/receipt?batch=${esc(b.id)}">View signed receipt</a></p>`;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Import batch</title></head>
<body style="font-family:system-ui;padding:24px;max-width:920px;margin:0 auto">
<h2>Stock CSV import batch</h2>
${banner}
<table border="1" cellpadding="6" style="border-collapse:collapse;font-size:14px;margin-bottom:12px">
<tr><th align="left">File</th><td>${esc(b.file_name || "(unnamed upload)")}</td></tr>
<tr><th align="left">SHA-256</th><td style="font-family:monospace">${esc(b.file_sha256)}</td></tr>
<tr><th align="left">Size</th><td>${b.file_bytes} bytes</td></tr>
<tr><th align="left">Rows</th><td>${b.total_rows} total · ${b.clean_rows} clean · ${b.reject_rows} rejected</td></tr>
<tr><th align="left">Staged by</th><td>${esc(b.maker_name)} · ${esc(b.made_at)}</td></tr>
<tr><th align="left">Checked by</th><td>${b.checked_at ? `${esc(b.checker_name)} · ${esc(b.checked_at)}` : "not yet checked"}</td></tr>
${b.applied_at ? `<tr><th align="left">Applied</th><td>${esc(b.applied_at)} · ${b.applied_rows} applied, ${b.unchanged_rows} unchanged</td></tr>` : ""}
</table>
${rejectRows ? `<table border="1" cellpadding="4" style="border-collapse:collapse;font-size:14px;margin-bottom:12px"><thead><tr><th>Line</th><th>Reason</th></tr></thead><tbody>${rejectRows}</tbody></table>` : ""}
${actions}
<p><a href="/pos/stocks">Back to stocks</a> · <a href="/pos/stocks/provenance">Audit trail</a></p>
</body></html>`;
  void db;
  return new NextResponse(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
