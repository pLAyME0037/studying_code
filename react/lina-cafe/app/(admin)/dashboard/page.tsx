import Link from "next/link";
import { connection } from "next/server";
import { AdminChrome } from "@/app/ui/admin-chrome";
import { getSessionUser, type AuthUser } from "@/app/lib/auth";
import { getI18n } from "@/app/lib/i18n";
import { queryAll, queryOne } from "@/app/lib/db";

// /dashboard — port of webc_pos src/dashboard/dashboard.c (dashboard_load)
// + display/layout/dashboard.h.tt, served by src/layout/dashboard.c with
// chrome title "Dashboard". One template, three role centers: role_code
// picks the workspace (SD-MANAGER / SD-CASHIER / SD-DRIVER / none).

// dashboard.c DAY_SECS, in ms — Date.now() is milliseconds (webc's now is
// time_t seconds), so the day offsets must be ms or the window collapses
// into "today".
const DAY_MS = 86400 * 1000;
const BAR_H = 72; // dashboard.c BAR_H — bar pixel ceiling
const SPARK_MID = 14;
const SPARK_AMP = 12;

type Kpi = {
  label: string;
  value: string;
  delta: string;
  deltaShow: boolean;
  deltaTone: number; // 1 green, 0 red, 2 neutral
  href?: string;
};
type ChartDay = {
  day: string;
  revenue: string;
  spending: string;
  revH: number;
  spendH: number;
  growthS: string;
};
type DayRow = { d: string; sales: number; n: number; mineSales: number; mineN: number };
type DashOrder = {
  number: string;
  time: string;
  who: string;
  total: string;
  status: string;
  toneCls: string;
};
type DashDeliv = {
  status: string;
  toneCls: string;
  recipient: string;
  phone: string;
  note: string;
  number: string;
};
type Bar = { value: string; pct: number; day: string };
type Ws = {
  kind: number;
  greeting: string;
  dateHuman: string;
  workspace: string;
  roleCls: string;
  roleLabel: string;
  kpis: Kpi[];
  attention: string;
  attentionHref: string;
  attentionCls: string;
  bars: Bar[];
  barsSum: string;
  hasShift: boolean;
  shiftSince: string;
  shiftCash: string;
  shiftOrg: string;
  recent: DashOrder[];
  delPending: number;
  delTransit: number;
  delDone: number;
  delivs: DashDeliv[];
  outOfStock: number;
  chart: ChartDay[];
  chartPts: string;
  chartRevSum: string;
  chartSpendSum: string;
  chartNet: string;
  chartNetTone: boolean;
  chartGrowth: string;
  chartGrowthTone: number;
  fifoValue: string;
  reorderCount: number;
  shrinkage: string;
  cashKhr: string;
  drafts: number;
  arOpen: string;
  apOpen: string;
  balanceChip: string;
  balanceOk: boolean;
  periodCode: string;
  periodStatus: string;
  burnHas: boolean;
  burnPct: number;
  burnSpent: string;
  burnCap: string;
};

// ---- helpers (dashboard.c: iso_day / local_hm / money / col_double) -----

// UTC day key — matches SQL substr(created_at, 1, 10) on stored UTC stamps.
function isoDay(t: number): string {
  return new Date(t).toISOString().slice(0, 10);
}

// "YYYY-MM-DDTHH:MM..." (stored UTC) -> shop-local "HH:MM". Bad/short
// input -> "-" (webc sscanf requires the literal 'T').
function localHm(iso: string | null | undefined): string {
  if (iso && iso.length >= 16) {
    const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
    if (m) {
      // timegm(parsed fields) then localtime_r — Date.UTC + local getters.
      const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]));
      const h = String(d.getHours()).padStart(2, "0");
      const mi = String(d.getMinutes()).padStart(2, "0");
      return `${h}:${mi}`;
    }
  }
  return "-";
}

function money(v: number): string {
  return v.toFixed(2) + " $";
}

// webc col_double: NULL text -> 0, non-numeric -> 0 (strtod).
function colNum(v: unknown): number {
  if (v === null || v === undefined) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function deltaPct(k: Kpi, cur: number, prev: number): void {
  k.deltaShow = true;
  if (prev <= 0) {
    k.delta = "no prior-period data";
    k.deltaTone = 2;
    return;
  }
  k.delta = `${(((cur - prev) * 100) / prev >= 0 ? "+" : "")}${(
    ((cur - prev) * 100) /
    prev
  ).toFixed(1)}% vs prior 7 days`;
  k.deltaTone = cur >= prev ? 1 : 0;
}

function orderTone(status: string | null | undefined): string {
  if (!status) return "bg-surface1 text-subtext0";
  if (status === "DELIVERED") return "bg-green/15 text-green";
  if (status === "CANCELLED") return "bg-red/15 text-red";
  if (status === "PENDING") return "bg-yellow/15 text-yellow";
  if (status === "PACKED") return "bg-teal/15 text-teal";
  if (status === "PAID") return "bg-blue/15 text-blue";
  if (status === "SHIPPED") return "bg-mauve/15 text-mauve";
  return "bg-surface1 text-subtext0";
}

function delivLabel(status: string | null | undefined): string {
  if (status === "pending") return "Pending";
  if (status === "in_transit") return "In transit";
  if (status === "delivered") return "Delivered";
  return status ? status : "-";
}

function delivTone(status: string | null | undefined): string {
  if (status === "delivered") return "bg-green/15 text-green";
  if (status === "in_transit") return "bg-blue/15 text-blue";
  if (status === "pending") return "bg-yellow/15 text-yellow";
  return "bg-surface1 text-subtext0";
}

// ---- queries (dashboard.c: q_days / q_counts / q_recent / ...) ----------

// node:sqlite labels unaliased expressions with the whole expression text
// (webc reads these rows positionally), so every computed column carries an
// alias matching the loader's field names.
const Q_DAYS =
  "SELECT substr(created_at, 1, 10) AS d, " +
  "COALESCE(SUM(total_amount), 0) AS sales, COUNT(*) AS n, " +
  "COALESCE(SUM(CASE WHEN staff_id = ? THEN total_amount ELSE 0 END), 0) AS mine_sales, " +
  "SUM(CASE WHEN staff_id = ? THEN 1 ELSE 0 END) AS mine_n " +
  "FROM orders " +
  "WHERE deleted_at IS NULL AND substr(created_at, 1, 10) >= ? " +
  "GROUP BY 1 ORDER BY 1;";

const Q_COUNTS =
  "SELECT " +
  "(SELECT COUNT(*) FROM inventory_stocks " +
  " WHERE deleted_at IS NULL AND quantity <= min_threshold) AS low, " +
  "(SELECT COUNT(*) FROM inventory_stocks " +
  " WHERE deleted_at IS NULL AND quantity <= 0) AS out0, " +
  "(SELECT COUNT(*) FROM cash " +
  " WHERE deleted_at IS NULL AND closed_at IS NULL) AS open, " +
  "(SELECT COUNT(*) FROM cash " +
  " WHERE deleted_at IS NULL AND closed_at IS NULL " +
  " AND substr(opened_at, 1, 10) < ?) AS stale, " +
  "(SELECT COUNT(*) FROM orders " +
  " WHERE deleted_at IS NULL AND order_status_dict_id = 'PENDING') AS pending, " +
  "(SELECT COUNT(*) FROM journals " +
  " WHERE status = 'DRAFT' AND deleted_at IS NULL) AS drafts;";

const Q_RECENT_TAIL =
  "FROM orders o " +
  "LEFT JOIN dictionaries d ON d.id = o.order_status_dict_id " +
  "AND d.deleted_at IS NULL " +
  "LEFT JOIN staff s ON s.id = o.staff_id AND s.deleted_at IS NULL " +
  "WHERE o.deleted_at IS NULL ";

const Q_RECENT_HEAD =
  "SELECT o.order_number AS number, o.created_at AS created, " +
  "o.total_amount AS total, " +
  "o.order_status_dict_id AS sid, COALESCE(d.label, '') AS label, " +
  "COALESCE((SELECT u.name FROM users u WHERE u.id = s.user_id), '') AS who ";

const Q_RECENT = Q_RECENT_HEAD + Q_RECENT_TAIL + "ORDER BY o.created_at DESC LIMIT 8;";
const Q_RECENT_MINE =
  Q_RECENT_HEAD +
  Q_RECENT_TAIL +
  "AND o.staff_id = ? ORDER BY o.created_at DESC LIMIT 8;";

const Q_SHIFT =
  "SELECT s.opened_at AS opened, s.opening_cash AS cash, " +
  "COALESCE(o.ou_name, '') AS org " +
  "FROM cash s " +
  "LEFT JOIN org_units o ON o.id = s.org_unit_id AND o.deleted_at IS NULL " +
  "WHERE s.staff_id = ? AND s.closed_at IS NULL AND s.deleted_at IS NULL " +
  "ORDER BY s.opened_at DESC LIMIT 1;";

const Q_OPEN_SHIFTS =
  "SELECT COUNT(*) AS open FROM cash " +
  "WHERE deleted_at IS NULL AND closed_at IS NULL;";

const Q_DEL_COUNTS =
  "SELECT delivery_status AS s, COUNT(*) AS n FROM deliveries " +
  "WHERE driver_staff_id = ? AND deleted_at IS NULL " +
  "AND delivery_status <> 'cancelled' GROUP BY delivery_status;";

const Q_DEL_LIST =
  "SELECT d.delivery_status AS s, d.recipient_name AS recipient, " +
  "d.recipient_phone AS phone, " +
  "d.delivery_address AS address, COALESCE(o.order_number, '') AS number " +
  "FROM deliveries d " +
  "LEFT JOIN orders o ON o.id = d.order_id " +
  "WHERE d.driver_staff_id = ? AND d.deleted_at IS NULL " +
  "AND d.delivery_status <> 'cancelled' " +
  "ORDER BY CASE d.delivery_status " +
  "WHEN 'pending' THEN 0 WHEN 'in_transit' THEN 1 ELSE 2 END, " +
  "COALESCE(d.dispatched_at, '') DESC LIMIT 12;";

// Finance workspace + manager stock widgets (dashboard.c q_cash / q_balance /
// q_ar_due / q_ap_due / q_period / q_burn / q_fifo / q_shrink adapted to the
// lina-cafe journal schema).
const Q_CHART_REV =
  "SELECT substr(created_at, 1, 10) AS d, " +
  "COALESCE(SUM(total_amount), 0) AS v FROM orders " +
  "WHERE deleted_at IS NULL AND substr(created_at, 1, 10) >= ? " +
  "GROUP BY 1;";

const Q_CHART_SPEND =
  "SELECT substr(j.post_date, 1, 10) AS d, " +
  "COALESCE(SUM(CASE WHEN jl.is_debit = 1 THEN jl.base_amount_khr " +
  "ELSE -jl.base_amount_khr END), 0) AS v " +
  "FROM journals j JOIN journal_lines jl ON jl.journal_id = j.id " +
  "JOIN chart_of_accounts a ON a.id = jl.account_id " +
  "WHERE j.status = 'POSTED' AND j.deleted_at IS NULL " +
  "AND a.account_type IN ('COGS', 'EXPENSE') " +
  "AND substr(j.post_date, 1, 10) >= ? GROUP BY 1;";

const Q_CASH =
  "SELECT a.account_code AS code, SUM(CASE WHEN jl.is_debit = 1 " +
  "THEN jl.base_amount_khr ELSE -jl.base_amount_khr END) AS bal " +
  "FROM journal_lines jl JOIN journals j ON j.id = jl.journal_id " +
  "JOIN chart_of_accounts a ON a.id = jl.account_id " +
  "WHERE j.status = 'POSTED' AND j.deleted_at IS NULL " +
  "AND a.account_code = '1010' GROUP BY a.account_code;";

const Q_BALANCE =
  "SELECT COALESCE(SUM(CASE WHEN jl.is_debit = 1 THEN jl.base_amount_khr " +
  "ELSE -jl.base_amount_khr END), 0) AS off " +
  "FROM journal_lines jl JOIN journals j ON j.id = jl.journal_id " +
  "WHERE j.status = 'POSTED' AND j.deleted_at IS NULL;";

const Q_AR_OPEN =
  "SELECT COALESCE(SUM(MAX(0, o.total_amount - COALESCE((SELECT SUM(p.amount) " +
  "FROM payments p WHERE p.order_id = o.id AND p.payment_status = 'COMPLETED' " +
  "AND p.deleted_at IS NULL), 0))), 0) AS amt FROM orders o " +
  "WHERE o.deleted_at IS NULL;";

const Q_AP_OPEN =
  "SELECT COALESCE(SUM(po.base_total_khr), 0) AS amt FROM purchase_orders po " +
  "WHERE po.status NOT IN ('RECEIVED', 'CANCELLED');";

const Q_BURN_SPENT =
  "SELECT COALESCE(SUM(CASE WHEN jl.is_debit = 1 THEN jl.base_amount_khr " +
  "ELSE -jl.base_amount_khr END), 0) AS amt FROM journal_lines jl " +
  "JOIN journals j ON j.id = jl.journal_id " +
  "JOIN chart_of_accounts a ON a.id = jl.account_id " +
  "WHERE j.status = 'POSTED' AND j.deleted_at IS NULL " +
  "AND j.fiscal_period_id = ? AND a.account_type = 'EXPENSE';";

const Q_FIFO =
  "SELECT COALESCE(SUM((qty_remaining_milli * unit_cost_khr + 500) / 1000), 0) AS v " +
  "FROM stock_cost_lots WHERE qty_remaining_milli > 0 AND deleted_at IS NULL;";

const Q_SHRINK =
  "SELECT COALESCE(SUM(jl.base_amount_khr), 0) AS amt FROM journal_lines jl " +
  "JOIN journals j ON j.id = jl.journal_id " +
  "JOIN chart_of_accounts a ON a.id = jl.account_id " +
  "WHERE j.status = 'POSTED' AND j.deleted_at IS NULL AND jl.is_debit = 1 " +
  "AND a.account_code = '6510' AND substr(j.post_date, 1, 7) = ?;";

function khr(v: number): string {
  return Math.round(v).toLocaleString("en-US") + " KHR";
}

// ---- loader -------------------------------------------------------------

async function dashboardLoad(au: AuthUser | null): Promise<Ws> {
  // The dashboard is request-time data (session, rolling 7-day windows,
  // live counts) — same as webc recomputing dashboard_load per request.
  // connection() opts this subtree out of prerendering, so Date.now() below
  // is legal (Next insight: blocking-prerender-current-time).
  await connection();
  const ws: Ws = {
    kind: 3,
    greeting: "",
    dateHuman: "",
    workspace: "Workspace",
    roleCls: "bg-surface1 text-subtext0 border-surface0",
    roleLabel: "No role",
    kpis: [],
    attention: "All clear - nothing needs attention",
    attentionHref: "",
    attentionCls: "border-green bg-green/10 text-green",
    bars: Array.from({ length: 7 }, () => ({ value: "", pct: 0, day: "" })),
    barsSum: "",
    hasShift: false,
    shiftSince: "",
    shiftCash: "",
    shiftOrg: "",
    recent: [],
    delPending: 0,
    delTransit: 0,
    delDone: 0,
    delivs: [],
    outOfStock: 0,
    chart: Array.from({ length: 7 }, () => ({
      day: "",
      revenue: "",
      spending: "",
      revH: 0,
      spendH: 0,
      growthS: "",
    })),
    chartPts: "",
    chartRevSum: "",
    chartSpendSum: "",
    chartNet: "",
    chartNetTone: true,
    chartGrowth: "",
    chartGrowthTone: 2,
    fifoValue: "",
    reorderCount: 0,
    shrinkage: "",
    cashKhr: "",
    drafts: 0,
    arOpen: "",
    apOpen: "",
    balanceChip: "",
    balanceOk: true,
    periodCode: "",
    periodStatus: "none",
    burnHas: false,
    burnPct: 0,
    burnSpent: "",
    burnCap: "",
  };

  const now = Date.now();
  const today = isoDay(now); // UTC day keys - matches SQL substr(created_at)
  // Header date is what the staff reads on the wall: local day.
  // Use a fixed-format toString() to avoid locale-dependent hydration mismatches.
  ws.dateHuman = new Date(now).toDateString();
  ws.greeting = `Good day, ${au && au.name ? au.name : "staff"}`;
  if (au && au.role) ws.roleLabel = au.role;

  // Workspace dispatch: role_code decides the center. No role -> generic
  // welcome and no queries (webc kind 3).
  const rc = au && au.role_code ? au.role_code : "";
  if (rc === "SD-MANAGER") {
    ws.kind = 0;
    ws.roleCls = "bg-lavender/15 text-lavender border-lavender/40";
    ws.workspace = "Manager workspace";
  } else if (rc === "SD-CASHIER") {
    ws.kind = 1;
    ws.roleCls = "bg-blue/15 text-blue border-blue/40";
    ws.workspace = "Counter workspace";
  } else if (rc === "SD-DRIVER") {
    ws.kind = 2;
    ws.roleCls = "bg-peach/15 text-peach border-peach/40";
    ws.workspace = "Delivery workspace";
  } else if (rc === "SD-FINANCE" || rc === "SD-OWNER") {
    ws.kind = 4;
    ws.roleCls = "bg-green/15 text-green border-green/40";
    ws.workspace = rc === "SD-OWNER" ? "Owner workspace" : "Finance workspace";
  } else {
    ws.kind = 3;
    return ws;
  }

  const staffId = au && au.staff_id ? au.staff_id : "";

  let low = 0;
  let out0 = 0;
  let stale = 0;
  let pending = 0;
  if (ws.kind !== 2) {
    const r = queryOne<{
      low: number;
      out0: number;
      open: number;
      stale: number;
      pending: number;
      drafts: number;
    }>(Q_COUNTS, today);
    if (r) {
      low = Number(r.low ?? 0);
      out0 = Number(r.out0 ?? 0);
      stale = Number(r.stale ?? 0);
      pending = Number(r.pending ?? 0);
      ws.drafts = Number(r.drafts ?? 0);
    }
    ws.outOfStock = out0;
  }

  // ---- driver: assigned deliveries (before the KPI strip reads them) ---
  if (ws.kind === 2 && staffId) {
    for (const r of queryAll<{ s: string; n: number }>(Q_DEL_COUNTS, staffId)) {
      const n = Number(r.n ?? 0);
      if (r.s === "pending") ws.delPending = n;
      else if (r.s === "in_transit") ws.delTransit = n;
      else if (r.s === "delivered") ws.delDone = n;
    }
    for (const r of queryAll<{
      s: string | null;
      recipient: string | null;
      phone: string | null;
      address: string | null;
      number: string | null;
    }>(Q_DEL_LIST, staffId)) {
      if (ws.delivs.length >= 12) break;
      ws.delivs.push({
        status: delivLabel(r.s),
        toneCls: delivTone(r.s),
        recipient: r.recipient ? r.recipient : "-",
        phone: r.phone ? r.phone : "-",
        note: r.address ? r.address : "-",
        number: r.number ? r.number : "-",
      });
    }
  }

  // ---- 14-day rollup (manager + counter) -------------------------------
  const drows: DayRow[] = [];
  let s7 = 0;
  let p7 = 0;
  let sToday = 0;
  let mine7 = 0;
  let n7 = 0;
  let pn7 = 0;
  let nToday = 0;
  let mn7 = 0;

  if (ws.kind === 0 || ws.kind === 1) {
    const w14 = isoDay(now - 13 * DAY_MS);
    const staffVal = staffId ? staffId : null;
    for (const r of queryAll<{
      d: string;
      sales: number;
      n: number;
      mine_sales: number;
      mine_n: number;
    }>(Q_DAYS, staffVal, staffVal, w14)) {
      if (drows.length >= 16) break;
      drows.push({
        d: r.d ? String(r.d) : "",
        sales: colNum(r.sales),
        n: Number(r.n ?? 0),
        mineSales: colNum(r.mine_sales),
        mineN: Number(r.mine_n ?? 0),
      });
    }

    for (let i = 0; i < 14; ++i) {
      const d = isoDay(now - i * DAY_MS);
      const r = drows.find((row) => row.d === d);
      if (!r) continue;
      if (i <= 6) {
        s7 += r.sales;
        n7 += r.n;
        mine7 += r.mineSales;
        mn7 += r.mineN;
      } else {
        p7 += r.sales;
        pn7 += r.n;
      }
      if (i === 0) {
        sToday = r.sales;
        nToday = r.n;
      }
    }
  }

  // ---- finance / owner workspace + manager stock widgets ---------------
  let financeOff = 0;
  if (ws.kind === 4) {
    ws.drafts = Number(
      queryOne<{ n: number }>(
        "SELECT COUNT(*) AS n FROM journals WHERE status = 'DRAFT' AND deleted_at IS NULL;",
      )?.n ?? 0,
    );
    const cash = queryOne<{ bal: number }>(Q_CASH);
    ws.cashKhr = khr(colNum(cash?.bal));
    financeOff = colNum(queryOne<{ off: number }>(Q_BALANCE)?.off);
    ws.balanceOk = Math.abs(financeOff) < 0.5;
    ws.balanceChip = ws.balanceOk
      ? "Balanced"
      : `Off by ${Math.round(financeOff)} KHR`;
    ws.arOpen = khr(colNum(queryOne<{ amt: number }>(Q_AR_OPEN)?.amt));
    ws.apOpen = khr(colNum(queryOne<{ amt: number }>(Q_AP_OPEN)?.amt));
    ws.periodCode = today.slice(0, 7);
    const period = queryOne<{ period_code: string; status: string; id: string }>(
      "SELECT id, period_code, status FROM fiscal_periods WHERE deleted_at IS NULL " +
        "AND start_date <= ? AND end_date >= ? ORDER BY start_date LIMIT 1;",
      today,
      today,
    );
    if (period) {
      ws.periodCode = String(period.period_code ?? ws.periodCode);
      ws.periodStatus = String(period.status ?? "none");
      const spent = colNum(
        queryOne<{ amt: number }>(Q_BURN_SPENT, period.id)?.amt,
      );
      ws.burnHas = false;
      ws.burnCap = khr(0);
      ws.burnSpent = khr(spent);
      ws.burnPct = 0;
    } else {
      ws.periodStatus = "none";
      ws.burnHas = false;
      ws.burnSpent = khr(0);
      ws.burnCap = khr(0);
    }
  }
  if (ws.kind === 0) {
    ws.reorderCount = low;
    ws.fifoValue = khr(
      colNum(queryOne<{ v: number }>(Q_FIFO)?.v),
    );
    ws.shrinkage = khr(
      colNum(queryOne<{ amt: number }>(Q_SHRINK, today.slice(0, 7))?.amt),
    );
  }

  // ---- KPI strip --------------------------------------------------------
  const addKpi = (label: string, value: string, href?: string): Kpi => {
    const k: Kpi = {
      label,
      value,
      delta: "",
      deltaShow: false,
      deltaTone: 2,
      href,
    };
    ws.kpis.push(k);
    return k;
  };
  if (ws.kind === 0) {
    let k = addKpi("Net sales (7d)", money(s7));
    deltaPct(k, s7, p7);

    k = addKpi("Transactions (7d)", String(n7));
    deltaPct(k, n7, pn7);

    k = addKpi("Avg basket (7d)", money(n7 > 0 ? s7 / n7 : 0));
    deltaPct(k, n7 > 0 ? s7 / n7 : 0, pn7 > 0 ? p7 / pn7 : 0);

    k = addKpi("Sales today", money(sToday));
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = `${nToday} orders`;

    k = addKpi("Low stock", String(low));
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = "at or below minimum";

    k = addKpi("Open shifts", "");
    {
      const r = queryOne<{ open: number }>(Q_OPEN_SHIFTS);
      k.value = String(r ? Number(r.open ?? 0) : 0);
    }
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = stale > 0 ? `${stale} open since an earlier day` : "all opened today";
  } else if (ws.kind === 1) {
    let k = addKpi("My sales (7d)", money(mine7));
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = `${mn7} orders`;

    k = addKpi("My avg basket (7d)", money(mn7 > 0 ? mine7 / mn7 : 0));

    k = addKpi("Team sales today", money(sToday));
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = `${nToday} orders`;

    k = addKpi("Out of stock", String(out0));
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = "products unavailable";
  } else if (ws.kind === 2) {
    let k = addKpi("Pending", String(ws.delPending));
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = "awaiting pickup";

    k = addKpi("In transit", String(ws.delTransit));
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = "on the road";

    k = addKpi("Delivered", String(ws.delDone));
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = "completed";
  } else if (ws.kind === 4) {
    let k = addKpi("Cash (KHR)", ws.cashKhr, "/reports/balance_sheet.html");
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = "drawer balance";

    k = addKpi("DRAFT entries", String(ws.drafts), "/pos/finance?status=DRAFT");
    k.deltaShow = true;
    k.deltaTone = ws.drafts > 0 ? 0 : 1;
    k.delta = ws.drafts > 0 ? "waiting to post" : "nothing pending";

    k = addKpi("AR open", ws.arOpen, "/reports/ar_aging.html");
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = "unpaid invoices";

    k = addKpi("AP open", ws.apOpen, "/reports/ap_aging.html");
    k.deltaShow = true;
    k.deltaTone = 2;
    k.delta = "open purchase orders";

    k = addKpi("Trial balance", ws.balanceChip, "/reports/trial_balance.html");
    k.deltaShow = true;
    k.deltaTone = ws.balanceOk ? 1 : 0;
    k.delta = ws.balanceOk ? "debits == credits" : "ledger does not tie";
  }

  // ---- 7-day revenue vs spending chart (manager + finance/owner) ------
  // Revenue = order totals; spending = posted COGS + EXPENSE journal debits
  // (0018 journal ledger). The sparkline plots day-over-day revenue growth
  // across the 14-day window (each chart day has its prior day inside).
  if (ws.kind === 0 || ws.kind === 4) {
    const w14 = isoDay(now - 13 * DAY_MS);
    const keys: string[] = [];
    for (let i = 0; i < 14; ++i) keys.push(isoDay(now - i * DAY_MS));
    const rev = new Array<number>(14).fill(0);
    const spend = new Array<number>(14).fill(0);
    for (const r of queryAll<{ d: string; v: number }>(Q_CHART_REV, w14)) {
      const idx = keys.indexOf(String(r.d ?? ""));
      if (idx >= 0) rev[idx] = colNum(r.v);
    }
    for (const r of queryAll<{ d: string; v: number }>(Q_CHART_SPEND, w14)) {
      const idx = keys.indexOf(String(r.d ?? ""));
      if (idx >= 0) spend[idx] = colNum(r.v);
    }
    let maxv = 0;
    for (let i = 0; i < 7; ++i) {
      if (rev[i] > maxv) maxv = rev[i];
      if (spend[i] > maxv) maxv = spend[i];
    }
    const pts: string[] = [];
    for (let i = 0; i < 7; ++i) {
      const ci = 6 - i; // chart index 0 = oldest, 6 = today
      const rv = rev[ci];
      const sp = spend[ci];
      ws.chart[i].day = `${keys[ci].slice(8, 10)}/${keys[ci].slice(5, 7)}`;
      ws.chart[i].revenue = money(rv);
      ws.chart[i].spending = money(sp);
      if (rv > 0) {
        const h = maxv > 0 ? Math.trunc((rv / maxv) * BAR_H) : BAR_H;
        ws.chart[i].revH = h < 2 ? 2 : h;
      }
      if (sp > 0) {
        const h = maxv > 0 ? Math.trunc((sp / maxv) * BAR_H) : BAR_H;
        ws.chart[i].spendH = h < 2 ? 2 : h;
      }
      const prev = rev[ci + 1];
      let g: number;
      if (prev <= 0) {
        g = rv > 0 ? 100 : 0;
        ws.chart[i].growthS = rv > 0 ? "new" : "0%";
      } else {
        g = ((rv - prev) / prev) * 100;
        ws.chart[i].growthS = `${g >= 0 ? "+" : ""}${g.toFixed(0)}%`;
      }
      const gy = Math.max(-100, Math.min(100, g));
      const y = SPARK_MID - (gy / 100) * SPARK_AMP;
      pts.push(`${(i * (100 / 6)).toFixed(1)},${y.toFixed(1)}`);
    }
    ws.chartPts = pts.join(" ");
    let r7 = 0;
    let rPrev = 0;
    let sp7 = 0;
    for (let i = 0; i < 7; ++i) {
      r7 += rev[i];
      sp7 += spend[i];
    }
    for (let i = 7; i < 14; ++i) rPrev += rev[i];
    ws.chartRevSum = money(r7);
    ws.chartSpendSum = money(sp7);
    ws.chartNet = money(r7 - sp7);
    ws.chartNetTone = r7 - sp7 >= 0;
    if (rPrev <= 0) {
      ws.chartGrowth = "no prior-period data";
      ws.chartGrowthTone = 2;
    } else {
      const g = ((r7 - rPrev) * 100) / rPrev;
      ws.chartGrowth = `${g >= 0 ? "+" : ""}${g.toFixed(1)}% vs prior 7 days`;
      ws.chartGrowthTone = r7 >= rPrev ? 1 : 0;
    }
  }

  // ---- attention line (priority: stock risk > stale shift > queue) ------
  if (ws.kind === 0) {
    if (low > 0) {
      ws.attentionCls = "border-red bg-red/10 text-red";
      ws.attentionHref = "/pos/stocks";
      ws.attention = `${low} products at or below minimum stock`;
    } else if (stale > 0) {
      ws.attentionCls = "border-yellow bg-yellow/10 text-yellow";
      ws.attentionHref = "/pos/shifts";
      ws.attention = `${stale} shift${stale === 1 ? "" : "s"} open since an earlier day`;
    } else if (pending > 0) {
      ws.attentionCls = "border-yellow bg-yellow/10 text-yellow";
      ws.attentionHref = "/pos/orders";
      ws.attention = `${pending} orders pending - start fulfilling`;
    }
  } else if (ws.kind === 1) {
    if (out0 > 0) {
      ws.attentionCls = "border-yellow bg-yellow/10 text-yellow";
      ws.attention = `${out0} products out of stock`;
    } else if (pending > 0) {
      ws.attentionCls = "border-yellow bg-yellow/10 text-yellow";
      ws.attentionHref = "/pos/orders";
      ws.attention = `${pending} orders pending in the queue`;
    }
  } else if (ws.kind === 2 && ws.delPending > 0) {
    ws.attentionCls = "border-yellow bg-yellow/10 text-yellow";
    ws.attention = `${ws.delPending} deliveries awaiting pickup`;
  }

  // ---- recent orders (manager: store, counter: mine) -------------------
  if (ws.kind === 0 || ws.kind === 1) {
    const mine = ws.kind === 1;
    const rows = mine
      ? queryAll<{
          number: string | null;
          created: string | null;
          total: number;
          sid: string | null;
          label: string | null;
          who: string | null;
        }>(Q_RECENT_MINE, staffId ? staffId : null)
      : queryAll<{
          number: string | null;
          created: string | null;
          total: number;
          sid: string | null;
          label: string | null;
          who: string | null;
        }>(Q_RECENT);
    for (const r of rows) {
      if (ws.recent.length >= 8) break;
      ws.recent.push({
        number: r.number ? r.number : "-",
        time: localHm(r.created),
        total: money(colNum(r.total)),
        status: r.label ? r.label : r.sid ? r.sid : "-",
        toneCls: orderTone(r.sid),
        who: r.who ? r.who : "-",
      });
    }
  }

  // ---- counter: my open shift ------------------------------------------
  if (ws.kind === 1 && staffId) {
    const r = queryOne<{
      opened: string | null;
      cash: number;
      org: string | null;
    }>(Q_SHIFT, staffId);
    if (r) {
      ws.hasShift = true;
      ws.shiftSince = localHm(r.opened);
      ws.shiftCash = money(colNum(r.cash));
      ws.shiftOrg = r.org ? r.org : "-";
    }
  }

  return ws;
}


function FinanceChart({ ws }: { ws: Ws }) {
  const growthTone =
    ws.chartGrowthTone === 1
      ? "bg-green/15 text-green"
      : ws.chartGrowthTone === 0
        ? "bg-red/15 text-red"
        : "bg-surface1 text-subtext0";
  return (
    <div className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-2">
      <div className="flex items-center justify-between flex-wrap gap-x-3 gap-y-1">
        <span className="text-xs text-overlay0 uppercase tracking-wide">
          Revenue vs spending - last 7 days
        </span>
        <div className="flex items-center gap-2 text-xs flex-wrap">
          <span className="flex items-center gap-1 text-subtext0">
            <span className="inline-block w-2.5 h-2.5 bg-blue" />
            Revenue
          </span>
          <span className="flex items-center gap-1 text-subtext0">
            <span className="inline-block w-2.5 h-2.5 bg-peach" />
            Spending
          </span>
          <span className={`px-1.5 py-0.5 font-medium ${growthTone}`}>
            {ws.chartGrowth}
          </span>
        </div>
      </div>
      <div className="flex items-center gap-3 text-xs flex-wrap">
        <span className="text-subtext0">
          Revenue{" "}
          <span className="font-semibold text-text">{ws.chartRevSum}</span>
        </span>
        <span className="text-subtext0">
          Spending{" "}
          <span className="font-semibold text-text">{ws.chartSpendSum}</span>
        </span>
        <span className="text-subtext0">
          Net{" "}
          <span
            className={`font-semibold ${
              ws.chartNetTone ? "text-green" : "text-red"
            }`}
          >
            {ws.chartNet}
          </span>
        </span>
      </div>
      <div className="flex items-end gap-1.5" style={{ height: BAR_H }}>
        {ws.chart.map((c, bi) => (
          <div
            key={bi}
            className="flex-1 h-full flex gap-0.5 items-end justify-center"
            data-chart-day
            title={`${c.revenue} rev · ${c.spending} spend · ${c.growthS} day-over-day`}
          >
            <div className="w-1/2 bg-blue" style={{ height: `${c.revH}px` }} />
            <div className="w-1/2 bg-peach" style={{ height: `${c.spendH}px` }} />
          </div>
        ))}
      </div>
      <svg
        viewBox="0 0 100 28"
        preserveAspectRatio="none"
        aria-hidden="true"
        className={`w-full h-7 ${
          ws.chartGrowthTone === 1
            ? "text-green"
            : ws.chartGrowthTone === 0
              ? "text-red"
              : "text-subtext0"
        }`}
      >
        <line
          x1="0"
          y1="14"
          x2="100"
          y2="14"
          stroke="currentColor"
          strokeOpacity="0.35"
          strokeDasharray="3 3"
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          points={ws.chartPts}
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="flex gap-1.5">
        {ws.chart.map((c, bi) => (
          <span key={bi} className="flex-1 text-center text-xs text-overlay0">
            {c.day}
          </span>
        ))}
      </div>
    </div>
  );
}

export const instant = false;
export async function generateMetadata() {
  return { title: "Dashboard" };
}

export default async function DashboardPage() {
  const me = await getSessionUser();
  const ws = await dashboardLoad(me);
  const { tr } = await getI18n();

  const kpiGridCls =
    ws.kpis.length >= 6
      ? "md:grid-cols-3 xl:grid-cols-6"
      : ws.kpis.length === 4
        ? "md:grid-cols-4"
        : "md:grid-cols-3";

  return (
    <AdminChrome title="Dashboard">
      <div className="px-3 py-3 flex flex-col gap-3">
        {/* workspace header: greeting + date + role chip + quick actions */}
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-xl font-bold text-text">{ws.greeting}</h2>
            <p className="text-xs text-subtext0 mt-0.5">
              {ws.dateHuman} · {ws.workspace}
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <span
              className={`px-2 py-1.5 text-xs font-semibold border ${ws.roleCls}`}
            >
              {ws.roleLabel}
            </span>
            {ws.kind === 0 && (
              <>
                <a
                  href="/pos/sale"
                  className="px-2.5 py-1.5 text-xs font-medium bg-blue text-onbase hover:brightness-90"
                >
                  New sale
                </a>
                <Link
                  href="/reports"
                  className="px-2.5 py-1.5 text-xs font-medium bg-surface1 text-text border border-surface0 hover:bg-surface0"
                >
                  Reports
                </Link>
                <a
                  href="/pos/alerts"
                  className="px-2.5 py-1.5 text-xs font-medium bg-surface1 text-text border border-surface0 hover:bg-surface0"
                >
                  Alerts
                </a>
              </>
            )}
            {ws.kind === 1 && (
              <>
                <a
                  href="/pos/sale"
                  className="px-2.5 py-1.5 text-xs font-medium bg-blue text-onbase hover:brightness-90"
                >
                  New sale
                </a>
                <a
                  href="/pos/shifts"
                  className="px-2.5 py-1.5 text-xs font-medium bg-surface1 text-text border border-surface0 hover:bg-surface0"
                >
                  Shifts
                </a>
                <Link
                  href="/reports"
                  className="px-2.5 py-1.5 text-xs font-medium bg-surface1 text-text border border-surface0 hover:bg-surface0"
                >
                  Reports
                </Link>
              </>
            )}
            {ws.kind === 4 && (
              <>
                <Link
                  href="/pos/finance"
                  className="px-2.5 py-1.5 text-xs font-medium bg-blue text-onbase hover:brightness-90"
                >
                  Finance
                </Link>
                <Link
                  href="/pos/finance/periods"
                  className="px-2.5 py-1.5 text-xs font-medium bg-surface1 text-text border border-surface0 hover:bg-surface0"
                >
                  Periods
                </Link>
                <Link
                  href="/reports"
                  className="px-2.5 py-1.5 text-xs font-medium bg-surface1 text-text border border-surface0 hover:bg-surface0"
                >
                  Reports
                </Link>
              </>
            )}
            <Link
              href="/"
              className="px-2.5 py-1.5 text-xs font-medium bg-surface1 text-text border border-surface0 hover:bg-surface0"
            >
              Shopping
            </Link>
            {ws.kind === 3 && (
              <span className="text-xs text-subtext0">
                No workspace assigned - ask a manager for a role.
              </span>
            )}
          </div>
        </div>

        {/* KPI strip */}
        {ws.kpis.length > 0 && (
          <div className={`grid grid-cols-2 gap-2 ${kpiGridCls}`}>
            {ws.kpis.map((k, ki) =>
              k.href ? (
                <Link
                  key={ki}
                  href={k.href}
                  className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-0.5 hover:brightness-95 transition-all"
                >
                  <span className="text-xs text-overlay0 uppercase tracking-wide">
                    {k.label}
                  </span>
                  <span className="text-xl font-bold text-text">{k.value}</span>
                  {k.deltaShow && (
                    <span
                      className={`text-xs ${
                        k.deltaTone === 1
                          ? "text-green"
                          : k.deltaTone === 0
                            ? "text-red"
                            : "text-subtext0"
                      }`}
                    >
                      {k.delta}
                    </span>
                  )}
                </Link>
              ) : (
                <div
                  key={ki}
                  className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-0.5"
                >
                  <span className="text-xs text-overlay0 uppercase tracking-wide">
                    {k.label}
                  </span>
                  <span className="text-xl font-bold text-text">{k.value}</span>
                  {k.deltaShow && (
                    <span
                      className={`text-xs ${
                        k.deltaTone === 1
                          ? "text-green"
                          : k.deltaTone === 0
                            ? "text-red"
                            : "text-subtext0"
                      }`}
                    >
                      {k.delta}
                    </span>
                  )}
                </div>
              ),
            )}
          </div>
        )}

        {/* attention line: one priority signal, straight to the fixing page */}
        {ws.kind !== 3 && (
          <>
            {ws.attentionHref ? (
              <a
                href={ws.attentionHref}
                className={`flex items-center justify-between gap-2 border-l-2 px-2.5 py-2 text-sm font-medium hover:brightness-95 ${ws.attentionCls}`}
              >
                <span>{ws.attention}</span>
                <span className="text-xs opacity-70">Open page</span>
              </a>
            ) : (
              <div
                className={`flex items-center gap-2 border-l-2 px-2.5 py-2 text-sm font-medium ${ws.attentionCls}`}
              >
                <span>{ws.attention}</span>
              </div>
            )}
          </>
        )}

        {/* manager stock widgets: links into the reports */}
        {ws.kind === 0 && (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
            <Link
              href="/reports/stock_value.html"
              className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-0.5 hover:brightness-95"
            >
              <span className="text-xs text-overlay0 uppercase tracking-wide">
                FIFO stock value
              </span>
              <span className="text-lg font-bold text-text">{ws.fifoValue}</span>
              <span className="text-xs text-subtext0">live lot cost →</span>
            </Link>
            <Link
              href="/reports/low_stock.html"
              className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-0.5 hover:brightness-95"
            >
              <span className="text-xs text-overlay0 uppercase tracking-wide">
                Reorder list
              </span>
              <span className="text-lg font-bold text-text">
                {ws.reorderCount}
              </span>
              <span className="text-xs text-subtext0">at or below minimum →</span>
            </Link>
            <Link
              href="/reports/stock_flow.html?period=month"
              className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-0.5 hover:brightness-95"
            >
              <span className="text-xs text-overlay0 uppercase tracking-wide">
                Shrinkage (this month)
              </span>
              <span className="text-lg font-bold text-text">{ws.shrinkage}</span>
              <span className="text-xs text-subtext0">stock out cost →</span>
            </Link>
          </div>
        )}

        {/* finance/owner widgets: fiscal period chip + budget burn bar + chart */}
        {ws.kind === 4 && (
          <>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-2">
              <div className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-1.5">
                <span className="text-xs text-overlay0 uppercase tracking-wide">
                  Fiscal period
                </span>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-bold text-text">
                    {ws.periodCode}
                  </span>
                  <span
                    className={`px-1.5 py-0.5 text-xs font-medium ${
                      ws.periodStatus === "OPEN"
                        ? "bg-green/15 text-green"
                        : ws.periodStatus === "CLOSED"
                          ? "bg-surface1 text-subtext0"
                          : "bg-yellow/15 text-yellow"
                    }`}
                  >
                    {ws.periodStatus}
                  </span>
                </div>
                <Link
                  href="/pos/finance/periods"
                  className="text-xs text-blue hover:underline"
                >
                  Review and lock periods →
                </Link>
              </div>
              <div className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-1.5">
                <span className="text-xs text-overlay0 uppercase tracking-wide">
                  Budget burn ({ws.periodCode})
                </span>
                {ws.burnHas ? (
                  <>
                    <div className="w-full bg-surface1 h-2">
                      <div
                        className="bg-blue h-2"
                        style={{ width: `${ws.burnPct}%` }}
                      />
                    </div>
                    <span className="text-xs text-subtext0">
                      {ws.burnSpent} of {ws.burnCap} ({ws.burnPct}%)
                    </span>
                  </>
                ) : (
                  <span className="text-xs text-subtext0">
                    No budget set for this period.
                  </span>
                )}
                <Link
                  href="/reports/budget_vs_actual.html"
                  className="text-xs text-blue hover:underline"
                >
                  Budget vs actual →
                </Link>
              </div>
            </div>
            <FinanceChart ws={ws} />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <Link
                href="/pos/finance"
                className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-0.5 hover:brightness-95"
              >
                <span className="text-xs text-overlay0 uppercase tracking-wide">
                  Journal ledger
                </span>
                <span className="text-sm font-semibold text-text">
                  COGS &amp; expense lines →
                </span>
              </Link>
              <Link
                href="/pos/finance/lines"
                className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-0.5 hover:brightness-95"
              >
                <span className="text-xs text-overlay0 uppercase tracking-wide">
                  Journal lines
                </span>
                <span className="text-sm font-semibold text-text">
                  Double-entry detail →
                </span>
              </Link>
              <Link
                href="/reports/trial_balance.html"
                className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-0.5 hover:brightness-95"
              >
                <span className="text-xs text-overlay0 uppercase tracking-wide">
                  Trial balance
                </span>
                <span className="text-sm font-semibold text-text">
                  Debits vs credits →
                </span>
              </Link>
            </div>
          </>
        )}

        {/* manager: chart + recent orders | counter: my shift + my orders */}
        {(ws.kind === 0 || ws.kind === 1) && (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-2">
            {ws.kind === 0 && <FinanceChart ws={ws} />}
            {ws.kind === 1 && (
              <div className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-2">
                <span className="text-xs text-overlay0 uppercase tracking-wide">
                  My shift
                </span>
                {ws.hasShift ? (
                  <>
                    <div className="border-l-2 border-green bg-green/10 px-2 py-1.5 flex flex-col gap-0.5">
                      <span className="text-sm font-semibold text-green">
                        Open since {ws.shiftSince}
                      </span>
                      <span className="text-xs text-subtext0">
                        Opening cash {ws.shiftCash} · {ws.shiftOrg}
                      </span>
                    </div>
                    <a
                      href="/pos/shifts"
                      className="px-2.5 py-1.5 text-xs font-medium bg-surface1 text-text border border-surface0 hover:bg-surface0 text-center"
                    >
                      Manage shift
                    </a>
                  </>
                ) : (
                  <>
                    <div className="border-l-2 border-yellow bg-yellow/10 px-2 py-1.5 flex flex-col gap-0.5">
                      <span className="text-sm font-semibold text-yellow">
                        No open shift
                      </span>
                      <span className="text-xs text-subtext0">
                        Open one before the first sale.
                      </span>
                    </div>
                    <a
                      href="/pos/shifts"
                      className="px-2.5 py-1.5 text-xs font-medium bg-blue text-onbase hover:brightness-90 text-center"
                    >
                      Open shift
                    </a>
                  </>
                )}
              </div>
            )}
            <div className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-1.5 xl:col-span-2">
              <div className="flex items-center justify-between">
                <span className="text-xs text-overlay0 uppercase tracking-wide">
                  {ws.kind === 0 ? "Recent orders" : "My recent orders"}
                </span>
                <a href="/pos/orders" className="text-xs text-blue hover:underline">
                  View all
                </a>
              </div>
              {ws.recent.length > 0 ? (
                <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-xs text-overlay0 border-b border-surface0">
                      <th className="py-1 pr-2 font-medium">
                        {tr("Order", "Order")}
                      </th>
                      <th className="py-1 pr-2 font-medium">
                        {tr("Time", "Time")}
                      </th>
                      <th className="py-1 pr-2 font-medium">
                        {tr("Cashier", "Cashier")}
                      </th>
                      <th className="py-1 pr-2 font-medium text-right">
                        {tr("Total", "Total")}
                      </th>
                      <th className="py-1 font-medium">
                        {tr("Status", "Status")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {ws.recent.map((o, ri) => (
                      <tr key={ri} className="border-b border-surface0/50" data-order-row>
                        <td className="py-1 pr-2 text-text font-medium">
                          {o.number}
                        </td>
                        <td className="py-1 pr-2 text-subtext0">{o.time}</td>
                        <td className="py-1 pr-2 text-subtext0">{o.who}</td>
                        <td className="py-1 pr-2 text-right text-text">
                          {o.total}
                        </td>
                        <td className="py-1">
                          <span
                            className={`px-1.5 py-0.5 text-xs font-medium ${o.toneCls}`}
                          >
                            {o.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              ) : (
                <span className="text-xs text-subtext0">No orders yet.</span>
              )}
            </div>
          </div>
        )}

        {/* driver: the assigned-deliveries run */}
        {ws.kind === 2 && (
          <div className="border border-surface0 bg-mantle px-2.5 py-2 flex flex-col gap-1.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs text-overlay0 uppercase tracking-wide">
                Assigned deliveries
              </span>
              <div className="flex items-center gap-1.5 text-xs">
                <span className="px-1.5 py-0.5 font-medium bg-yellow/15 text-yellow">
                  {ws.delPending} pending
                </span>
                <span className="px-1.5 py-0.5 font-medium bg-blue/15 text-blue">
                  {ws.delTransit} in transit
                </span>
                <span className="px-1.5 py-0.5 font-medium bg-green/15 text-green">
                  {ws.delDone} delivered
                </span>
              </div>
            </div>
            {ws.delivs.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-overlay0 border-b border-surface0">
                    <th className="py-1 pr-2 font-medium">
                      {tr("Order", "Order")}
                    </th>
                    <th className="py-1 pr-2 font-medium">
                      {tr("Recipient", "Recipient")}
                    </th>
                    <th className="py-1 pr-2 font-medium">
                      {tr("Phone", "Phone")}
                    </th>
                    <th className="py-1 pr-2 font-medium">
                      {tr("Destination", "Destination")}
                    </th>
                    <th className="py-1 font-medium">
                      {tr("Status", "Status")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {ws.delivs.map((d, di) => (
                    <tr key={di} className="border-b border-surface0/50" data-deliv-row>
                      <td className="py-1 pr-2 text-text font-medium">
                        {d.number}
                      </td>
                      <td className="py-1 pr-2 text-subtext0">{d.recipient}</td>
                      <td className="py-1 pr-2 text-subtext0">{d.phone}</td>
                      <td className="py-1 pr-2 text-subtext0">{d.note}</td>
                      <td className="py-1">
                        <span
                          className={`px-1.5 py-0.5 text-xs font-medium ${d.toneCls}`}
                        >
                          {d.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
                </div>
            ) : (
              <span className="text-xs text-subtext0">
                No deliveries assigned right now.
              </span>
            )}
          </div>
        )}

        {/* generic: no role yet */}
        {ws.kind === 3 && (
          <div className="border border-surface0 bg-mantle px-2.5 py-3 text-sm text-subtext0">
            This account has no workspace yet. A manager can grant one on the
            Roles page.
            <Link href="/" className="text-blue hover:underline">
              Open the storefront
            </Link>
            .
          </div>
        )}
      </div>
    </AdminChrome>
  );
}
