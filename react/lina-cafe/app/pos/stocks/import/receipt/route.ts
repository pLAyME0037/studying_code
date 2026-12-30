import { NextResponse } from "next/server";
import { esc, loadBatch, receiptHash } from "@/app/lib/stock-import";

// GET /pos/stocks/import/receipt?batch=<id> - standalone print-first signed
// receipt (webc_pos serve_pos_stocks_import_receipt): maker + checker
// signature blocks, payload SHA-256, receipt SHA-256 over the immutable
// columns. Renders for any status (pending = awaiting signature).
export async function GET(request: Request) {
  const url = new URL(request.url);
  const id = url.searchParams.get("batch") ?? "";
  if (!id) return new NextResponse("Missing batch id", { status: 400 });
  const b = loadBatch(id);
  if (!b) return new NextResponse("Batch not found", { status: 404 });

  const rhash = receiptHash(b);
  const badge = esc(b.status);
  const outcome =
    b.status === "applied"
      ? `Applied ${b.applied_rows < 0 ? 0 : b.applied_rows} row(s), ${b.unchanged_rows < 0 ? 0 : b.unchanged_rows} unchanged, ${b.reject_rows} rejected.`
      : b.status === "rejected"
        ? "Rejected - nothing was applied."
        : "Pending - not yet checked.";
  const checkedBy = b.checked_at
    ? `${esc(b.checker_name)} (${esc(b.checker_id)}) &middot; ${esc(b.checked_at)}`
    : "";
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>CSV import receipt</title>
<style>
body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#111;background:#fff;margin:0;padding:32px;}
.doc{max-width:760px;margin:0 auto;}
h1{font-size:22px;margin:0 0 4px;}
.sub{color:#555;font-size:13px;margin-bottom:16px;}
.badge{display:inline-block;padding:2px 10px;border-radius:999px;font-size:12px;font-weight:600;color:#fff;background:#666;}
.badge.applied{background:#15803d;}
.badge.rejected{background:#b91c1c;}
.badge.pending{background:#a16207;}
table{width:100%;border-collapse:collapse;font-size:14px;margin:14px 0 6px;}
td,th{border:1px solid #d4d4d8;padding:7px 10px;text-align:left;vertical-align:top;}
th{width:190px;background:#f4f4f5;font-weight:600;}
.hash{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:12px;word-break:break-all;}
.sigs{display:flex;gap:24px;margin-top:22px;}
.sig{flex:1;border:1px solid #d4d4d8;padding:14px 16px;}
.sig .lbl{font-size:11px;letter-spacing:.08em;text-transform:uppercase;color:#555;}
.sig .nm{font-size:15px;font-weight:600;margin-top:6px;}
.sig .rule{border-bottom:1px solid #111;height:44px;margin-top:10px;}
.sig .meta{font-size:12px;color:#555;margin-top:6px;}
.note{font-size:12px;color:#555;margin-top:18px;border-top:1px solid #d4d4d8;padding-top:10px;}
@media print{body{padding:0;}.doc{max-width:none;}.sig{break-inside:avoid;}@page{size:A4;margin:16mm;}}
</style></head><body><div class="doc">
<h1>CSV import receipt</h1>
<div class="sub">Batch <span class="hash">${esc(b.id)}</span> &middot; immutable record of a maker/checker stock import</div>
<span class="badge ${badge}">${badge}</span>
<table>
<tr><th>File</th><td>${esc(b.file_name || "(unnamed upload)")}</td></tr>
<tr><th>Payload SHA-256</th><td class="hash">${esc(b.file_sha256)}</td></tr>
<tr><th>Size</th><td>${b.file_bytes} bytes</td></tr>
<tr><th>Rows</th><td>${b.total_rows} total &middot; ${b.clean_rows} clean &middot; ${b.reject_rows} rejected</td></tr>
<tr><th>Outcome</th><td>${esc(outcome)}</td></tr>
<tr><th>Staged by</th><td>${esc(b.maker_name)} (${esc(b.maker_id)}) &middot; ${esc(b.made_at)}</td></tr>
<tr><th>Checked by</th><td>${checkedBy || "awaiting signature"}</td></tr>
<tr><th>Receipt SHA-256</th><td class="hash">${esc(rhash)}</td></tr>
</table>
<div class="sigs">
<div class="sig"><div class="lbl">Maker</div><div class="nm">${esc(b.maker_name)}</div><div class="rule"></div><div class="meta">${esc(b.maker_id)} &middot; ${esc(b.made_at)}</div></div>
<div class="sig"><div class="lbl">Checker</div><div class="nm">${b.checked_at ? esc(b.checker_name) : "awaiting signature"}</div><div class="rule"></div><div class="meta">${b.checked_at ? `${esc(b.checker_id)} &middot; ${esc(b.checked_at)}` : ""}</div></div>
</div>
<div class="note">Generated from the immutable import_batches row: the payload SHA-256 proves the approved file is byte-identical to the uploaded one; the receipt SHA-256 covers batch id, payload hash, both parties and the timestamps. Print this page for the paper file (A4 print styles included).</div>
</div></body></html>`;
  return new NextResponse(html, {
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}
