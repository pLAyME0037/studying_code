import { createHash } from "node:crypto";
import { db, queryOne } from "./db";

// Maker/checker stock CSV import (webc_pos src/pos/stock_csv.c + migration
// 0019_import_provenance) adapted to lina-cafe's REAL inventory_stocks
// quantities. Payload frozen in import_batches; checker applies atomically.

export const CSV_MAX_ROWS = 1024;
export const CSV_MAX_ERRORS = 128;

export type CsvReject = { line: number; msg: string };
export type CsvCleanRow = {
  line: number;
  stock_id: string;
  have_milli: number;
  want_milli: number;
};
export type CsvCheck = {
  fatal: string | null;
  rows: CsvCleanRow[];
  errors: CsvReject[];
  totalRows: number;
};

function splitLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (inQuote) {
      if (c === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuote = false;
        }
      } else {
        cur += c;
      }
    } else if (c === '"' && cur.length === 0) {
      inQuote = true;
    } else if (c === ",") {
      out.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out;
}

function parseQtyMilli(raw: string, milli: boolean): number | null {
  const s = raw.trim();
  if (milli) {
    if (!/^[+-]?\d+$/.test(s)) return null;
    const n = Number(s);
    return Number.isSafeInteger(n) ? n : null;
  }
  if (!/^[+-]?(\d+\.?\d*|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.round(n * 1000);
}

export function validateStockCsv(
  rawContent: string,
  sessionOrg: string,
): CsvCheck {
  const result: CsvCheck = { fatal: null, rows: [], errors: [], totalRows: 0 };
  let content = rawContent;
  if (content.charCodeAt(0) === 0xfeff) content = content.slice(1);
  const lines = content.split(/\r?\n/);
  if (lines.length === 0) {
    result.fatal = "Empty CSV";
    return result;
  }
  const header = splitLine(lines[0]).map((h) => h.trim());
  const col = (name: string) => header.indexOf(name);
  const colSku = col("sku");
  const colQtyMilli = col("quantity_milli");
  const colQty = col("quantity");
  const colOrg = col("org_unit_id");
  const colVar = col("variant_id");
  const colId = col("id");
  const milli = colQtyMilli !== -1;
  if (colSku === -1 || (colQtyMilli === -1 && colQty === -1)) {
    result.fatal =
      "Invalid header: a CSV needs at least 'sku' and 'quantity_milli' " +
      "(or legacy 'quantity'); optional: 'org_unit_id', 'variant_id', 'id'.";
    return result;
  }

  const reject = (line: number, msg: string) => {
    if (result.errors.length < CSV_MAX_ERRORS) {
      result.errors.push({ line, msg });
    }
  };

  for (let i = 1; i < lines.length; i++) {
    const ln = lines[i];
    if (ln.trim() === "") continue;
    const lineNo = i + 1;
    const fields = splitLine(ln);
    if (fields.length !== header.length) {
      reject(lineNo, `expected ${header.length} columns, got ${fields.length}`);
      continue;
    }
    if (result.rows.length >= CSV_MAX_ROWS) {
      result.fatal = `Too many rows (limit is ${CSV_MAX_ROWS} per import).`;
      return result;
    }
    result.totalRows++;
    const sku = (fields[colSku] ?? "").trim();
    const qtyRaw = milli
      ? fields[colQtyMilli] ?? ""
      : fields[colQty] ?? "";
    const qtyMilli = parseQtyMilli(qtyRaw, milli);
    if (qtyMilli === null) {
      reject(
        lineNo,
        milli
          ? `bad quantity '${qtyRaw}' (integer milli-units required)`
          : `bad quantity '${qtyRaw}'`,
      );
      continue;
    }
    if (qtyMilli <= 0) {
      reject(lineNo, `quantity must be greater than zero (got ${qtyMilli})`);
      continue;
    }

    let stockId = "";
    let haveMilli = 0;
    const rowId = colId !== -1 ? (fields[colId] ?? "").trim() : "";
    if (rowId) {
      const s = queryOne<{ id: string; quantity: number; product_sku: string }>(
        "SELECT s.id, s.quantity, p.sku AS product_sku FROM inventory_stocks s " +
          "JOIN products p ON p.id = s.product_id " +
          "WHERE s.id = ? AND s.deleted_at IS NULL AND p.deleted_at IS NULL;",
        rowId,
      );
      if (!s) {
        reject(lineNo, `unknown stock row '${rowId}'`);
        continue;
      }
      if (s.product_sku !== sku) {
        reject(lineNo, `stock row '${rowId}' does not match SKU '${sku}'`);
        continue;
      }
      stockId = String(s.id);
      haveMilli = Math.round(Number(s.quantity ?? 0) * 1000);
    } else {
      const org =
        (colOrg !== -1 ? (fields[colOrg] ?? "").trim() : "") || sessionOrg;
      if (!org) {
        reject(lineNo, "no org_unit_id in the row and none in the session");
        continue;
      }
      const product = queryOne<{ id: string }>(
        "SELECT id FROM products WHERE sku = ? AND deleted_at IS NULL LIMIT 1;",
        sku,
      );
      if (!product?.id) {
        reject(lineNo, `unknown SKU '${sku}'`);
        continue;
      }
      const variantGiven = colVar !== -1;
      const variant = variantGiven ? (fields[colVar] ?? "").trim() : "";
      const sql = variantGiven
        ? "SELECT id, quantity FROM inventory_stocks WHERE org_unit_id = ? " +
          "AND product_id = ? AND variant_id IS ? AND deleted_at IS NULL LIMIT 2;"
        : "SELECT id, quantity FROM inventory_stocks WHERE org_unit_id = ? " +
          "AND product_id = ? AND deleted_at IS NULL LIMIT 2;";
      const query = db.prepare(sql);
      const rows = (
        variantGiven
          ? query.all(org, product.id, variant || null)
          : query.all(org, product.id)
      ) as { id: string; quantity: number }[];
      if (rows.length === 0) {
        reject(
          lineNo,
          variantGiven
            ? `no stock row for SKU '${sku}' (org ${org}, variant ${variant || "(none)"})`
            : `no stock row for SKU '${sku}' (org ${org})`,
        );
        continue;
      }
      if (rows.length > 1) {
        reject(
          lineNo,
          `SKU '${sku}' has several stock rows in ${org} - add a variant_id column to disambiguate`,
        );
        continue;
      }
      stockId = String(rows[0].id);
      haveMilli = Math.round(Number(rows[0].quantity ?? 0) * 1000);
    }

    const dup = result.rows.find((r) => r.stock_id === stockId);
    if (dup) {
      reject(
        lineNo,
        `duplicate row for SKU '${sku}' (already set at line ${dup.line})`,
      );
      continue;
    }
    result.rows.push({ line: lineNo, stock_id: stockId, have_milli: haveMilli, want_milli: qtyMilli });
  }
  if (result.rows.length === 0 && result.errors.length === 0) {
    result.fatal = "The CSV has a header but no data rows.";
  }
  return result;
}

export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export type ImportBatch = {
  id: string;
  kind: string;
  file_name: string;
  file_sha256: string;
  file_bytes: number;
  file_text: string;
  maker_org: string;
  total_rows: number;
  clean_rows: number;
  reject_rows: number;
  reject_report: string;
  status: string;
  maker_id: string;
  maker_name: string;
  made_at: string;
  checker_id: string;
  checker_name: string;
  checked_at: string;
  applied_at: string;
  applied_rows: number;
  unchanged_rows: number;
};

export function loadBatch(id: string): ImportBatch | undefined {
  return queryOne<ImportBatch>(
    "SELECT b.id, b.kind, COALESCE(b.file_name, '') AS file_name, b.file_sha256, " +
      "b.file_bytes, b.file_text, COALESCE(b.maker_org, '') AS maker_org, " +
      "b.total_rows, b.clean_rows, b.reject_rows, " +
      "COALESCE(b.reject_report, '') AS reject_report, b.status, b.maker_id, " +
      "COALESCE(u.name, '') AS maker_name, b.made_at, " +
      "COALESCE(b.checker_id, '') AS checker_id, " +
      "COALESCE(c.name, '') AS checker_name, " +
      "COALESCE(b.checked_at, '') AS checked_at, " +
      "COALESCE(b.applied_at, '') AS applied_at, " +
      "COALESCE(b.applied_rows, -1) AS applied_rows, " +
      "COALESCE(b.unchanged_rows, -1) AS unchanged_rows " +
      "FROM import_batches b JOIN users u ON u.id = b.maker_id " +
      "LEFT JOIN users c ON c.id = b.checker_id WHERE b.id = ?;",
    id,
  );
}

export function stageBatch(args: {
  fileName: string | null;
  text: string;
  makerId: string;
  makerOrg: string;
  check: CsvCheck;
}): string {
  const { fileName, text, makerId, makerOrg, check } = args;
  const sha = sha256Hex(text);
  const seed = sha256Hex(`stocks|${sha}|${makerId}|${Date.now()}`);
  const id = seed.slice(0, 32);
  const report = check.errors
    .map((e) => `${e.line}\t${e.msg}`)
    .join("\n");
  db.prepare(
    "INSERT INTO import_batches (id, kind, file_name, file_sha256, file_bytes, " +
      "file_text, maker_org, total_rows, clean_rows, reject_rows, " +
      "reject_report, maker_id) VALUES (?, 'stocks', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);",
  ).run(
    id,
    fileName && fileName.length > 0 ? fileName : null,
    sha,
    Buffer.byteLength(text, "utf8"),
    text,
    makerOrg || null,
    check.totalRows,
    check.rows.length,
    check.errors.length,
    report || null,
    makerId,
  );
  return id;
}

export function applyBatchRows(
  batch: ImportBatch,
  check: CsvCheck,
  batchId: string,
): { applied: number; unchanged: number; error?: string } {
  let applied = 0;
  let unchanged = 0;
  const upd = db.prepare(
    "UPDATE inventory_stocks SET quantity = ?, " +
      "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?;",
  );
  const led = db.prepare(
    "INSERT INTO stock_ledger (stock_id, reference_type, reference_id, " +
      "quantity_change, balance_after, note) VALUES (?, 'ADJUST', ?, ?, ?, ?);",
  );
  for (const r of check.rows) {
    if (r.want_milli === r.have_milli) {
      unchanged++;
      continue;
    }
    const want = r.want_milli / 1000;
    const delta = (r.want_milli - r.have_milli) / 1000;
    try {
      upd.run(want, r.stock_id);
      led.run(
        r.stock_id,
        batchId,
        delta.toFixed(4),
        want.toFixed(4),
        `CSV import line ${r.line}`,
      );
      applied++;
    } catch (e) {
      return {
        applied: 0,
        unchanged: 0,
        error: e instanceof Error ? e.message : "apply failed",
      };
    }
  }
  void batch;
  return { applied, unchanged };
}

export function receiptHash(b: ImportBatch): string {
  const canon = [
    b.id,
    b.file_sha256,
    b.maker_id,
    b.made_at,
    b.checker_id,
    b.checked_at,
    b.applied_at,
    String(b.applied_rows),
    b.status,
  ].join("|");
  return sha256Hex(canon);
}

export function appendExportLog(args: {
  kind: string;
  fileName: string;
  body: string;
  userId: string;
  rowCount?: number;
}): void {
  try {
    const sha = sha256Hex(args.body);
    const id = sha256Hex(`${args.kind}|${sha}|${args.userId}|${Date.now()}`).slice(0, 32);
    const rows =
      args.rowCount ??
      Math.max(0, args.body.split("\n").filter((l) => l.length > 0).length - 1);
    db.prepare(
      "INSERT INTO export_logs (id, kind, file_name, file_sha256, bytes, row_count, user_id) " +
        "VALUES (?, ?, ?, ?, ?, ?, ?);",
    ).run(
      id,
      args.kind,
      args.fileName,
      sha,
      Buffer.byteLength(args.body, "utf8"),
      rows,
      args.userId,
    );
  } catch (e) {
    console.error("export_logs insert failed:", e);
  }
}

export function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
