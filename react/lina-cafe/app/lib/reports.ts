import { queryAll } from "./db";

// Report registry — port of webc_pos src/report/report.c adapted to the
// lina-cafe schema (orders.total_amount REAL, journal_lines.is_debit,
// journals.post_date, inventory_stocks.quantity REAL).

export type ReportColType = "text" | "date" | "money" | "num";

export type ReportColumn = { label: string; type: ReportColType };

export type ReportBucket = {
  value: string; // day | week | month | year
  column: string; // SQL bucket expression placeholder key
  label: string;
};

export type ReportDef = {
  id: string;
  title: string;
  sql: string | null; // null = empty report (tables not present in this schema)
  columns: ReportColumn[];
  buckets?: ReportBucket[];
};

const DEFAULT_BUCKETS: ReportBucket[] = [
  { value: "day", column: "day", label: "Day" },
  { value: "week", column: "week", label: "Week" },
  { value: "month", column: "month", label: "Month" },
  { value: "year", column: "year", label: "Year" },
];

export const REPORTS: ReportDef[] = [
  {
    id: "sales_summary",
    title: "Sales & Delivery Report",
    sql:
      "SELECT order_number, order_date, branch_name, " +
      "COALESCE(customer_name, '') AS customer_name, cashier_name, " +
      "total_amount, total_paid, COALESCE(delivery_status, '') AS delivery_status " +
      "FROM v_pos_sales_delivery_report " +
      "WHERE order_date >= {from} AND order_date < {to_excl} " +
      "ORDER BY order_date;",
    columns: [
      { label: "Order No.", type: "text" },
      { label: "Date", type: "date" },
      { label: "Branch", type: "text" },
      { label: "Customer", type: "text" },
      { label: "Cashier", type: "text" },
      { label: "Total", type: "money" },
      { label: "Paid", type: "money" },
      { label: "Delivery", type: "text" },
    ],
  },
  {
    id: "daily_orders",
    title: "Daily Orders Report",
    sql:
      "SELECT o.order_number, o.created_at, o.total_amount, " +
      "COALESCE(d.label, '') AS status " +
      "FROM orders o LEFT JOIN dictionaries d ON o.order_status_dict_id = d.id " +
      "WHERE o.deleted_at IS NULL " +
      "AND o.created_at >= {from} AND o.created_at < {to_excl} " +
      "ORDER BY o.created_at DESC;",
    columns: [
      { label: "Order No.", type: "text" },
      { label: "Date", type: "date" },
      { label: "Total", type: "money" },
      { label: "Status", type: "text" },
    ],
  },
  {
    id: "low_stock",
    title: "Low Stock Report",
    sql:
      "SELECT p.name, COALESCE(v.sku, p.sku, '') AS sku, " +
      "s.quantity, s.min_threshold, s.max_threshold " +
      "FROM inventory_stocks s " +
      "JOIN products p ON s.product_id = p.id " +
      "LEFT JOIN product_variants v ON s.variant_id = v.id " +
      "WHERE s.deleted_at IS NULL AND p.deleted_at IS NULL " +
      "AND s.quantity <= s.min_threshold " +
      "ORDER BY s.quantity;",
    columns: [
      { label: "Product", type: "text" },
      { label: "SKU", type: "text" },
      { label: "On hand", type: "num" },
      { label: "Min", type: "num" },
      { label: "Max", type: "num" },
    ],
  },
  {
    id: "product_ranking",
    title: "Top Product Ranking",
    sql:
      "SELECT p.name, SUM(oi.quantity) AS qty, SUM(oi.total_line) AS revenue " +
      "FROM order_items oi JOIN products p ON oi.product_id = p.id " +
      "JOIN orders o ON oi.order_id = o.id " +
      "WHERE oi.deleted_at IS NULL AND o.deleted_at IS NULL " +
      "AND p.deleted_at IS NULL " +
      "AND o.created_at >= {from} AND o.created_at < {to_excl} " +
      "GROUP BY p.id, p.name ORDER BY qty DESC;",
    columns: [
      { label: "Product", type: "text" },
      { label: "Qty sold", type: "num" },
      { label: "Revenue", type: "money" },
    ],
  },
  {
    id: "trial_balance",
    title: "Trial Balance",
    sql:
      "SELECT coa.account_code, coa.account_name, coa.account_type, " +
      "coa.normal_balance, " +
      "COALESCE(SUM(CASE WHEN jl.is_debit = 1 THEN jl.base_amount_khr ELSE 0 END), 0) AS debit, " +
      "COALESCE(SUM(CASE WHEN jl.is_debit = 0 THEN jl.base_amount_khr ELSE 0 END), 0) AS credit, " +
      "COALESCE(SUM(CASE " +
      "WHEN coa.normal_balance = 'DEBIT' AND jl.is_debit = 1 THEN jl.base_amount_khr " +
      "WHEN coa.normal_balance = 'DEBIT' AND jl.is_debit = 0 THEN -jl.base_amount_khr " +
      "WHEN coa.normal_balance = 'CREDIT' AND jl.is_debit = 0 THEN jl.base_amount_khr " +
      "ELSE -jl.base_amount_khr END), 0) AS balance " +
      "FROM chart_of_accounts coa " +
      "LEFT JOIN journal_lines jl ON jl.account_id = coa.id " +
      "AND jl.journal_id IN (SELECT id FROM journals WHERE status = 'POSTED' " +
      "AND deleted_at IS NULL AND post_date >= {from} AND post_date < {to_excl}) " +
      "WHERE coa.is_postable = 1 AND coa.deleted_at IS NULL " +
      "GROUP BY coa.id, coa.account_code, coa.account_name, coa.account_type, coa.normal_balance " +
      "ORDER BY coa.account_code;",
    columns: [
      { label: "Code", type: "text" },
      { label: "Account", type: "text" },
      { label: "Type", type: "text" },
      { label: "Normal", type: "text" },
      { label: "Debit", type: "money" },
      { label: "Credit", type: "money" },
      { label: "Balance", type: "money" },
    ],
  },
  {
    id: "income_statement",
    title: "Income Statement",
    sql:
      "SELECT j.fiscal_period_id AS period, COALESCE(o.ou_code, '') AS branch, " +
      "a.account_type, a.account_code, a.account_name, " +
      "SUM(CASE " +
      "WHEN a.account_type = 'REVENUE' AND jl.is_debit = 0 THEN jl.base_amount_khr " +
      "WHEN a.account_type = 'REVENUE' AND jl.is_debit = 1 THEN -jl.base_amount_khr " +
      "WHEN a.account_type IN ('COGS', 'EXPENSE') AND jl.is_debit = 1 THEN jl.base_amount_khr " +
      "ELSE -jl.base_amount_khr END) AS amount_khr " +
      "FROM journals j JOIN journal_lines jl ON jl.journal_id = j.id " +
      "JOIN chart_of_accounts a ON jl.account_id = a.id " +
      "LEFT JOIN org_units o ON j.org_unit_id = o.id " +
      "WHERE j.status = 'POSTED' AND j.deleted_at IS NULL " +
      "AND a.account_type IN ('REVENUE', 'COGS', 'EXPENSE') " +
      "AND j.post_date >= {from} AND j.post_date < {to_excl} " +
      "GROUP BY j.fiscal_period_id, o.ou_code, a.account_type, a.account_code, a.account_name " +
      "ORDER BY j.fiscal_period_id, a.account_code;",
    columns: [
      { label: "Period", type: "text" },
      { label: "Branch", type: "text" },
      { label: "Type", type: "text" },
      { label: "Code", type: "text" },
      { label: "Account", type: "text" },
      { label: "Amount", type: "money" },
    ],
  },
  {
    id: "balance_sheet",
    title: "Balance Sheet",
    sql:
      "SELECT a.account_type, a.account_code, a.account_name, " +
      "SUM(CASE WHEN a.normal_balance = 'DEBIT' " +
      "THEN CASE WHEN jl.is_debit = 1 THEN jl.base_amount_khr ELSE -jl.base_amount_khr END " +
      "ELSE CASE WHEN jl.is_debit = 0 THEN jl.base_amount_khr ELSE -jl.base_amount_khr END END) AS balance_khr " +
      "FROM journals j JOIN journal_lines jl ON jl.journal_id = j.id " +
      "JOIN chart_of_accounts a ON jl.account_id = a.id " +
      "WHERE j.status = 'POSTED' AND j.deleted_at IS NULL " +
      "AND a.account_type IN ('ASSET', 'LIABILITY', 'EQUITY') " +
      "AND j.post_date >= {from} AND j.post_date < {to_excl} " +
      "GROUP BY a.account_type, a.account_code, a.account_name " +
      "ORDER BY a.account_type, a.account_code;",
    columns: [
      { label: "Type", type: "text" },
      { label: "Code", type: "text" },
      { label: "Account", type: "text" },
      { label: "Balance", type: "money" },
    ],
  },
  {
    id: "ar_aging",
    title: "Accounts Receivable Aging",
    sql:
      "SELECT o.order_number AS invoice_no, " +
      "COALESCE((SELECT u.name FROM users u WHERE u.customer_id = o.customer_id " +
      "AND u.deleted_at IS NULL LIMIT 1), COALESCE(o.customer_id, '')) AS customer, " +
      "o.created_at AS due_date, " +
      "MAX(0, o.total_amount - COALESCE((SELECT SUM(p.amount) FROM payments p " +
      "WHERE p.order_id = o.id AND p.payment_status = 'COMPLETED' AND p.deleted_at IS NULL), 0)) AS balance_due, " +
      "CAST(julianday('now') - julianday(o.created_at) AS INTEGER) AS days_overdue, " +
      "CASE WHEN julianday('now') - julianday(o.created_at) <= 0 THEN 'current' " +
      "WHEN julianday('now') - julianday(o.created_at) <= 30 THEN '1-30' " +
      "WHEN julianday('now') - julianday(o.created_at) <= 60 THEN '31-60' " +
      "WHEN julianday('now') - julianday(o.created_at) <= 90 THEN '61-90' " +
      "ELSE '90+' END AS aging_bucket " +
      "FROM orders o WHERE o.deleted_at IS NULL " +
      "AND o.created_at >= {from} AND o.created_at < {to_excl} " +
      "AND o.total_amount > COALESCE((SELECT SUM(p.amount) FROM payments p " +
      "WHERE p.order_id = o.id AND p.payment_status = 'COMPLETED' AND p.deleted_at IS NULL), 0) " +
      "ORDER BY due_date;",
    columns: [
      { label: "Invoice", type: "text" },
      { label: "Customer", type: "text" },
      { label: "Due date", type: "date" },
      { label: "Balance due", type: "money" },
      { label: "Days overdue", type: "num" },
      { label: "Bucket", type: "text" },
    ],
  },
  {
    id: "ap_aging",
    title: "Accounts Payable Aging",
    sql:
      "SELECT po.po_number AS bill_number, COALESCE(v.vendor_name, po.vendor_id) AS vendor, " +
      "po.created_at AS due_date, po.base_total_khr AS balance_due, " +
      "CAST(julianday('now') - julianday(po.created_at) AS INTEGER) AS days_overdue, " +
      "CASE WHEN julianday('now') - julianday(po.created_at) <= 30 THEN '1-30' " +
      "WHEN julianday('now') - julianday(po.created_at) <= 60 THEN '31-60' " +
      "WHEN julianday('now') - julianday(po.created_at) <= 90 THEN '61-90' " +
      "ELSE '90+' END AS aging_bucket " +
      "FROM purchase_orders po LEFT JOIN vendors v ON v.id = po.vendor_id " +
      "WHERE po.status NOT IN ('RECEIVED', 'CANCELLED') " +
      "AND po.created_at >= {from} AND po.created_at < {to_excl} " +
      "ORDER BY due_date;",
    columns: [
      { label: "Bill", type: "text" },
      { label: "Vendor", type: "text" },
      { label: "Due date", type: "date" },
      { label: "Balance due", type: "money" },
      { label: "Days overdue", type: "num" },
      { label: "Bucket", type: "text" },
    ],
  },
  {
    id: "budget_vs_actual",
    title: "Budget vs Actual",
    sql: null,
    columns: [
      { label: "Period", type: "text" },
      { label: "Cost center", type: "text" },
      { label: "Cost center name", type: "text" },
      { label: "Code", type: "text" },
      { label: "Account", type: "text" },
      { label: "Budget", type: "money" },
      { label: "Actual", type: "money" },
      { label: "Remaining", type: "money" },
    ],
  },
  {
    id: "payroll_run",
    title: "Payroll Run Report",
    sql: null,
    columns: [
      { label: "Run", type: "text" },
      { label: "Period", type: "text" },
      { label: "Staff code", type: "text" },
      { label: "Name", type: "text" },
      { label: "Base salary", type: "money" },
      { label: "Gross pay", type: "money" },
      { label: "Tax", type: "money" },
      { label: "NSSF employee", type: "money" },
      { label: "Net pay", type: "money" },
      { label: "Company cost", type: "money" },
      { label: "Status", type: "text" },
    ],
  },
  {
    id: "stock_flow",
    title: "Stock Flow",
    sql:
      "SELECT {bucket} AS bucket, " +
      "COALESCE(SUM(buy_in), 0) AS buy_in, " +
      "COALESCE(SUM(cogs), 0) AS cogs, " +
      "COALESCE(SUM(shrinkage), 0) AS shrinkage " +
      "FROM ( " +
      "SELECT {bucket_expr:l.received_at} AS bucket, " +
      "(l.qty_received_milli / 1000.0) * l.unit_cost_khr AS buy_in, 0 AS cogs, 0 AS shrinkage " +
      "FROM stock_cost_lots l WHERE l.deleted_at IS NULL " +
      "AND l.received_at >= {from} AND l.received_at < {to_excl} " +
      "UNION ALL " +
      "SELECT {bucket_expr:j.post_date} AS bucket, 0 AS buy_in, " +
      "CASE WHEN a.account_code = '5010' THEN jl.base_amount_khr ELSE 0 END AS cogs, " +
      "CASE WHEN a.account_code = '6510' THEN jl.base_amount_khr ELSE 0 END AS shrinkage " +
      "FROM journals j JOIN journal_lines jl ON jl.journal_id = j.id " +
      "JOIN chart_of_accounts a ON a.id = jl.account_id " +
      "WHERE j.status = 'POSTED' AND j.deleted_at IS NULL " +
      "AND j.post_date >= {from} AND j.post_date < {to_excl} " +
      ") t GROUP BY bucket ORDER BY bucket;",
    columns: [
      { label: "Period", type: "text" },
      { label: "Buy-in", type: "money" },
      { label: "COGS", type: "money" },
      { label: "Shrinkage", type: "money" },
    ],
    buckets: DEFAULT_BUCKETS,
  },
  {
    id: "stock_value",
    title: "FIFO Stock Value",
    sql:
      "SELECT COALESCE(v.sku, p.sku, '') AS sku, p.name AS product, " +
      "o.ou_code AS branch, COALESCE(v.variant_name, '') AS variant, " +
      "s.quantity AS qty, " +
      "COALESCE((SELECT SUM((l.qty_remaining_milli * l.unit_cost_khr + 500) / 1000) " +
      "FROM stock_cost_lots l WHERE l.org_unit_id = s.org_unit_id " +
      "AND l.product_id = s.product_id " +
      "AND (l.variant_id = s.variant_id OR (l.variant_id IS NULL AND s.variant_id IS NULL)) " +
      "AND l.deleted_at IS NULL AND l.qty_remaining_milli > 0), 0) AS fifo_value " +
      "FROM inventory_stocks s " +
      "JOIN products p ON s.product_id = p.id " +
      "JOIN org_units o ON s.org_unit_id = o.id " +
      "LEFT JOIN product_variants v ON s.variant_id = v.id " +
      "WHERE s.deleted_at IS NULL AND p.deleted_at IS NULL " +
      "ORDER BY o.ou_code, sku;",
    columns: [
      { label: "SKU", type: "text" },
      { label: "Product", type: "text" },
      { label: "Branch", type: "text" },
      { label: "Variant", type: "text" },
      { label: "On hand", type: "num" },
      { label: "FIFO value", type: "money" },
    ],
  },
  {
    id: "stock_reconciliation",
    title: "Stock Reconciliation",
    sql:
      "SELECT o.ou_code AS branch, COALESCE(v.sku, p.sku, '') AS sku, " +
      "COALESCE(v.variant_name, '') AS variant, " +
      "s.quantity AS book_qty, COALESCE(l.ledger_qty, 0) AS catalog_qty, " +
      "COALESCE(l.ledger_qty, 0) - s.quantity AS drift " +
      "FROM inventory_stocks s " +
      "JOIN products p ON s.product_id = p.id " +
      "JOIN org_units o ON s.org_unit_id = o.id " +
      "LEFT JOIN product_variants v ON s.variant_id = v.id " +
      "LEFT JOIN (SELECT stock_id, SUM(quantity_change) AS ledger_qty " +
      "FROM stock_ledger WHERE deleted_at IS NULL GROUP BY stock_id) l ON l.stock_id = s.id " +
      "WHERE s.deleted_at IS NULL AND p.deleted_at IS NULL " +
      "ORDER BY o.ou_code, sku;",
    columns: [
      { label: "Branch", type: "text" },
      { label: "SKU", type: "text" },
      { label: "Variant", type: "text" },
      { label: "Stock on hand", type: "num" },
      { label: "Ledger qty", type: "num" },
      { label: "Drift", type: "num" },
    ],
  },
];

export function findReport(id: string): ReportDef | undefined {
  return REPORTS.find((r) => r.id === id);
}

export function reportHasRange(def: ReportDef): boolean {
  return def.sql !== null && def.sql.includes("{from}");
}

export type ReportParams = {
  from: string;
  to: string;
  toExcl: string;
  bucket: ReportBucket | null;
};

function validDate(d: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
  const [y, m, day] = d.split("-").map(Number);
  if (y < 1900 || y > 9999 || m < 1 || m > 12) return false;
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return day >= 1 && day <= days;
}

function shiftDate(d: string, delta: number): string {
  const [y, m, day] = d.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, day + delta));
  return dt.toISOString().slice(0, 10);
}

export function parseReportParams(
  query: URLSearchParams,
  def: ReportDef,
): ReportParams | null {
  const today = new Date().toISOString().slice(0, 10);
  let to = query.get("to") || "";
  let from = query.get("from") || "";
  if (from && !validDate(from)) return null;
  if (to && !validDate(to)) return null;
  if (!to) to = today;
  if (!from) from = to.slice(0, 8) + "01";
  if (from > to) return null;

  let bucket: ReportBucket | null = null;
  if (def.buckets && def.buckets.length > 0) {
    bucket = def.buckets[0];
    const p = query.get("period");
    if (p !== null && p !== "") {
      const hit = def.buckets.find((b) => b.value === p);
      if (!hit) return null;
      bucket = hit;
    }
  }
  return { from, to, toExcl: shiftDate(to, 1), bucket };
}

function bucketExpr(kind: string, dateExpr: string): string {
  const d = `date(${dateExpr})`;
  switch (kind) {
    case "week":
      return `strftime('%Y-W%W', ${d})`;
    case "month":
      return `substr(${d}, 1, 7)`;
    case "year":
      return `substr(${d}, 1, 4)`;
    default:
      return `substr(${d}, 1, 10)`;
  }
}

export function formatMoney(v: unknown): string {
  const n = Number(v ?? 0);
  if (!Number.isFinite(n)) return String(v ?? "");
  return n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatNum(v: unknown): string {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  if (!Number.isFinite(n)) return String(v);
  if (Math.abs(n - Math.trunc(n)) < 1e-9) {
    return Math.trunc(n).toLocaleString("en-US");
  }
  return n.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

export function formatDateHuman(v: unknown): string {
  const s = String(v ?? "");
  if (s.length < 10) return s;
  const dt = new Date(s.length === 10 ? s + "T00:00:00Z" : s);
  if (Number.isNaN(dt.getTime())) return s;
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const day = String(dt.getUTCDate()).padStart(2, "0");
  const mon = months[dt.getUTCMonth()];
  const yr = dt.getUTCFullYear();
  const hh = String(dt.getUTCHours()).padStart(2, "0");
  const mi = String(dt.getUTCMinutes()).padStart(2, "0");
  return s.length >= 16 ? `${day} ${mon} ${yr}, ${hh}:${mi}` : `${day} ${mon} ${yr}`;
}

export function escapeHtml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export type ReportData = {
  columns: ReportColumn[];
  rawRows: unknown[][];
  cells: string[][];
  totals: string[] | null;
  rowCount: number;
};

export function runReport(def: ReportDef, params: ReportParams): ReportData {
  let rawRows: unknown[][] = [];
  if (def.sql !== null) {
    let sql = def.sql;
    // {bucket_expr:<col>} expanded per bucket kind; {bucket} becomes the
    // outer bucket column alias (already selected inside subquery).
    const kind = params.bucket?.value ?? "day";
    sql = sql.replace(/\{bucket_expr:([^}]+)\}/g, (_m, col: string) =>
      bucketExpr(kind, col.trim()),
    );
    sql = sql.replace(/\{bucket\}/g, "bucket");
    const bind: unknown[] = [];
    sql = sql.replace(/\{from\}/g, () => {
      bind.push(params.from);
      return "?";
    });
    sql = sql.replace(/\{to_excl\}/g, () => {
      bind.push(params.toExcl);
      return "?";
    });
    sql = sql.replace(/\{to\}/g, () => {
      bind.push(params.to);
      return "?";
    });
    const rows = queryAll<Record<string, unknown>>(sql, ...bind);
    rawRows = rows.map((r) => Object.values(r));
  }

  const isNum = def.columns.map((c) => c.type === "money" || c.type === "num");
  const sums = def.columns.map(() => 0);
  const cells = rawRows.map((row) =>
    row.map((v, ci) => {
      const col = def.columns[ci];
      if (!col) return String(v ?? "");
      if (col.type === "date") return formatDateHuman(v);
      if (col.type === "money") {
        sums[ci] += Number(v ?? 0);
        return formatMoney(v);
      }
      if (col.type === "num") {
        sums[ci] += Number(v ?? 0);
        return formatNum(v);
      }
      return String(v ?? "");
    }),
  );
  let totals: string[] | null = null;
  if (rawRows.length > 0 && isNum.some(Boolean)) {
    totals = def.columns.map((c, ci) => {
      if (!isNum[ci]) return "";
      return c.type === "money" ? formatMoney(sums[ci]) : formatNum(sums[ci]);
    });
  }
  return { columns: def.columns, rawRows, cells, totals, rowCount: rawRows.length };
}

export function reportViewUrl(def: ReportDef, params: ReportParams, raw = false): string {
  const q = new URLSearchParams();
  if (raw) q.set("raw", "1");
  if (params.bucket) q.set("period", params.bucket.value);
  if (reportHasRange(def)) {
    q.set("from", params.from);
    q.set("to", params.to);
  }
  return `/reports/${def.id}.html?${q.toString()}`;
}

export type ReportDocOptions = {
  raw: boolean;
  generatedAt?: string;
};

export function buildReportHtml(
  def: ReportDef,
  params: ReportParams,
  data: ReportData,
  opts: ReportDocOptions,
): string {
  const rangeLabel = reportHasRange(def) ? `${params.from} .. ${params.to}` : "Snapshot";
  const generated = opts.generatedAt ?? new Date().toISOString().slice(0, 16).replace("T", " ");
  const th = data.columns
    .map((c) => {
      const num = c.type === "money" || c.type === "num";
      return `<th${num ? ' class="num"' : ""} bgcolor="#1f2937"><font color="#ffffff">${escapeHtml(c.label)}</font></th>`;
    })
    .join("");
  const bodyRows = data.cells
    .map((row, ri) => {
      const bg = ri % 2 ? ' bgcolor="#f3f4f6"' : "";
      const tds = row
        .map((v, ci) => {
          const num = data.columns[ci]?.type === "money" || data.columns[ci]?.type === "num";
          return num
            ? `<td class="num">${escapeHtml(v)}</td>`
            : `<td>${escapeHtml(v)}</td>`;
        })
        .join("");
      return `<tr${bg}>${tds}</tr>`;
    })
    .join("\n");
  let totalRow = "";
  if (data.totals) {
    let lbl = false;
    const tds = data.totals
      .map((v, ci) => {
        const num = data.columns[ci]?.type === "money" || data.columns[ci]?.type === "num";
        if (!num) {
          if (!lbl) {
            lbl = true;
            return "<td><b>Total</b></td>";
          }
          return "<td></td>";
        }
        return `<td class="num"><b>${escapeHtml(v)}</b></td>`;
      })
      .join("");
    totalRow = `<tr bgcolor="#e5e7eb">${tds}</tr>`;
  }
  const cfg = JSON.stringify({
    chrome: false,
    pageLabel: "Page",
    ofLabel: "of",
  });
  const sheet = opts.raw
    ? `<script id="rpt-cfg" type="application/json">${cfg}</script>\n<script src="/js/ReportSheets.js"></script>`
    : "";
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${escapeHtml(def.title)}</title>
<style>
@page { size: A4; margin: 1.6cm 1.4cm 1.5cm 1.4cm; }
body { font-family: "DejaVu Sans", "Noto Sans Khmer", sans-serif; font-size: 9.5pt; color: #1a1a1a; margin: 0; }
.num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
.rpt-letterhead { text-align: center; margin: 8px 0 2px; }
.rpt-letterhead .motto { font-size: 11pt; font-weight: bold; }
.rpt-letterhead .shop { font-size: 9pt; color: #475569; }
.rpt-title { text-align: center; font-weight: bold; margin: 8px 0; }
.rpt-meta { display: flex; justify-content: space-between; font-size: 8pt; color: #475569; margin-bottom: 4px; border-bottom: 1px solid #cbd5e1; padding-bottom: 3px; }
table.rpt { border-collapse: collapse; width: 100%; }
</style>
</head>
<body>
<div class="rpt-letterhead">
  <div class="motto">Delina Cafe</div>
  <div class="shop">Internal Management Report</div>
</div>
<p class="rpt-title">${escapeHtml(def.title)}</p>
<div class="rpt-meta"><span>${escapeHtml(rangeLabel)}</span><span>Generated ${escapeHtml(generated)} · Rows: ${data.rowCount}</span></div>
<table class="rpt" border="1" cellpadding="1" cellspacing="0" width="100%">
<tbody>
<tr>${th}</tr>
${bodyRows}
${totalRow}
</tbody>
</table>
${sheet}
</body>
</html>`;
}

export function reportCsv(def: ReportDef, data: ReportData): string {
  const q = (v: string) =>
    /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  const lines = [def.columns.map((c) => q(c.label)).join(",")];
  for (const row of data.cells) lines.push(row.map(q).join(","));
  return lines.join("\r\n") + "\r\n";
}
