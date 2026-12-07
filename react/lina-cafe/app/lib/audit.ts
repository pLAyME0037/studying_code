// System blame protocol (webc_pos src/core/audit.c): every admin mutation
// writes one audit_logs row with the signed-in actor, role, request path,
// client IP/user-agent, severity and before/after JSON snapshots. Storefront
// activity uses customer_interactions instead (see shop-activity.ts);
// audit_logs is admin-only.
import type { NextRequest } from "next/server";
import { db, queryOne } from "./db";
import { getSessionUser } from "./auth";

const VALUE_MAX = 400;
const REDACT = /password|passwd|secret|token|hash|session/i;

export type AuditActor = { id: string; role: string };

// Resolve the signed-in actor once per request (getSessionUser is cached).
export async function auditActor(): Promise<AuditActor> {
  const user = await getSessionUser();
  return { id: user?.id ?? "", role: user?.role ?? "" };
}

// Snapshot one row as a JSON object (column -> string value, secrets
// redacted, long values truncated). NULL when the row is gone.
export function auditSnapshot(table: string, id: string): string | null {
  if (!table || !id) return null;
  const row = queryOne<Record<string, unknown>>(
    `SELECT * FROM ${table} WHERE id = ?;`,
    id,
  );
  if (row === undefined) return null;
  const out: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(row)) {
    if (REDACT.test(key)) {
      out[key] = "[redacted]";
    } else if (value === null || value === undefined) {
      out[key] = null;
    } else {
      out[key] = String(value).slice(0, VALUE_MAX);
    }
  }
  return JSON.stringify(out);
}

// Id of the row the create handler just inserted (SQLite last_insert_rowid).
export function auditLastInsertId(table: string): string | null {
  if (!table) return null;
  const row = queryOne<{ id: string }>(
    `SELECT id FROM ${table} WHERE rowid = last_insert_rowid();`,
  );
  return row?.id ?? null;
}

// Severity rule (INFO/WARN/CRITICAL) for a table+action pair.
export function auditSeverityFor(table: string, action: string): string {
  const critical =
    table === "users" ||
    table === "roles" ||
    table === "permissions" ||
    table === "role_permissions" ||
    table === "user_roles" ||
    table === "staff" ||
    table === "payments" ||
    table === "orders" ||
    table === "financial_ledgers" ||
    table === "inventory_stocks" ||
    table === "products" ||
    table === "product_reviews";
  if (action === "DELETE" || action === "SOFT_DELETE") {
    return critical ? "CRITICAL" : "WARN";
  }
  if (action === "RESTORE") return "WARN";
  if (critical && action === "UPDATE") return "WARN";
  return "INFO";
}

// Source label for a request path: POS / STORE / AUTH / APP.
export function auditSourceForPath(pathname: string): string {
  if (pathname === "/pos" || pathname.startsWith("/pos/")) return "POS";
  if (pathname.startsWith("/product")) return "STORE";
  if (pathname.startsWith("/cart")) return "STORE";
  if (pathname.startsWith("/checkout")) return "STORE";
  if (pathname.startsWith("/order")) return "STORE";
  if (pathname.startsWith("/login")) return "AUTH";
  if (pathname.startsWith("/logout")) return "AUTH";
  if (pathname.startsWith("/signup")) return "AUTH";
  if (pathname.startsWith("/switch")) return "AUTH";
  return "APP";
}

// Client IP: X-Forwarded-For's first hop (proxied Next), else the runtime's
// x-real-ip. Node route handlers do not expose the raw socket.
export function auditClientIp(headers: Headers): string {
  const xff = headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0].trim();
    if (first) return first;
  }
  return headers.get("x-real-ip")?.trim() ?? "";
}

// Request context captured before a dbRun() transaction (NextRequest in
// route handlers, headers() in Server Actions).
export type AuditRequest = { pathname: string; ip: string; userAgent: string };

export function auditRequestFromNext(request: NextRequest): AuditRequest {
  return {
    pathname: request.nextUrl.pathname,
    ip: auditClientIp(request.headers),
    userAgent: request.headers.get("user-agent") ?? "",
  };
}

export function auditRequestFromHeaders(
  pathname: string,
  headers: Headers,
): AuditRequest {
  return {
    pathname,
    ip: auditClientIp(headers),
    userAgent: headers.get("user-agent") ?? "",
  };
}

export type AuditInput = {
  request: AuditRequest;
  table: string;
  recordId: string;
  action: string;
  oldValues?: string | null;
  newValues?: string | null;
  severity?: string;
  reason?: string;
  actor?: AuditActor;
};

// INSERT into audit_logs. Synchronous on purpose: callers run it inside
// dbRun() so a failed audit row rolls the mutation back (fail closed).
export function auditLog(input: AuditInput): void {
  const actor = input.actor ?? { id: "", role: "" };
  const severity =
    input.severity && input.severity.length > 0
      ? input.severity
      : auditSeverityFor(input.table, input.action);
  db.prepare(
    "INSERT INTO audit_logs " +
      "(user_id, actor_role, table_name, record_id, action, " +
      " old_values, new_values, ip, user_agent, request_path, " +
      " reason, severity, source) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);",
  ).run(
    actor.id.length > 0 ? actor.id : null,
    actor.role,
    input.table,
    input.recordId,
    input.action,
    input.oldValues ?? null,
    input.newValues ?? null,
    input.request.ip,
    input.request.userAgent,
    input.request.pathname,
    input.reason ?? "",
    severity,
    auditSourceForPath(input.request.pathname),
  );
}
