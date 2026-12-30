import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getSessionUser, hashPassword, verifyPassword } from "@/app/lib/auth";
import { db, queryOne } from "@/app/lib/db";
import { auditLog, auditRequestFromNext } from "@/app/lib/audit";
import { accountErrorResponse } from "@/app/lib/account-render";

// POST /account/password — webc_pos serve_auth_account_password
// (src/auth/auth.c): verify current, enforce 6+ chars + optional confirm,
// rehash with a fresh salt, audit WARN. Does not re-mint the session.
function redirect303(location: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: location } });
}

export async function POST(request: NextRequest): Promise<Response> {
  const me = await getSessionUser();
  if (!me) return redirect303("/login?next=/account");

  const form = await request.formData();
  const text = (key: string): string => {
    const v = form.get(key);
    return typeof v === "string" ? v : "";
  };
  let cur_pw = text("current_password");
  if (cur_pw.length === 0) cur_pw = text("old_password");
  const new_pw = text("new_password");
  const confirm_pw = text("confirm_password");

  const exists = queryOne<{ id: string }>(
    "SELECT id FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1;",
    me.id,
  );
  if (!exists) return redirect303("/login?next=/account");

  let err = "";
  if (cur_pw.length === 0 || new_pw.length === 0) {
    err = "err_password_fill";
  } else if (new_pw.length < 6) {
    err = "err_password_short";
  } else if (confirm_pw.length > 0 && confirm_pw !== new_pw) {
    err = "err_password_match";
  } else {
    const row = queryOne<{ password_hash: string }>(
      "SELECT COALESCE(password_hash,'') AS password_hash FROM users " +
        "WHERE id = ? AND deleted_at IS NULL LIMIT 1;",
      me.id,
    );
    if (!row?.password_hash || !verifyPassword(cur_pw, row.password_hash)) {
      err = "err_password";
    }
  }

  if (!err) {
    try {
      const hash = hashPassword(new_pw, randomUUID());
      db.prepare(
        "UPDATE users SET password_hash = ?, " +
          "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?;",
      ).run(hash, me.id);
      auditLog({
        request: auditRequestFromNext(request),
        table: "users",
        recordId: me.id,
        action: "UPDATE",
        newValues: JSON.stringify({ password_changed: true }),
        severity: "WARN",
        actor: { id: me.id, role: me.role || "CUSTOMER" },
      });
    } catch {
      err = "err_sys";
    }
  }

  if (err) return accountErrorResponse(request, "pw_err", err);
  return redirect303("/account");
}
