import { NextRequest, NextResponse } from "next/server";
import { SID_COOKIE, getSessionUser, verifyPassword } from "@/app/lib/auth";
import { db, queryOne } from "@/app/lib/db";
import { auditLog, auditRequestFromNext } from "@/app/lib/audit";
import { accountErrorResponse } from "@/app/lib/account-render";

// POST /account/delete — webc_pos serve_auth_account_delete
// (src/auth/auth.c): verify password, txn soft-delete user + drop all its
// sessions + audit DELETE WARN, clear webc_sid cookie, 303 home.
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
  let pw = text("password");
  if (pw.length === 0) pw = text("current_password");

  const exists = queryOne<{ id: string }>(
    "SELECT id FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1;",
    me.id,
  );
  if (!exists) return redirect303("/login?next=/account");

  let err = "";
  if (pw.length === 0) {
    err = "err_password_fill";
  } else {
    const row = queryOne<{ password_hash: string }>(
      "SELECT COALESCE(password_hash,'') AS password_hash FROM users " +
        "WHERE id = ? AND deleted_at IS NULL LIMIT 1;",
      me.id,
    );
    if (!row?.password_hash || !verifyPassword(pw, row.password_hash)) {
      err = "err_password";
    }
  }

  if (!err) {
    db.exec("BEGIN");
    try {
      db.prepare(
        "UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ','now'), " +
          "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?;",
      ).run(me.id);
      db.prepare("DELETE FROM user_sessions WHERE user_id = ?;").run(me.id);
      auditLog({
        request: auditRequestFromNext(request),
        table: "users",
        recordId: me.id,
        action: "DELETE",
        newValues: JSON.stringify({ self_service: true }),
        severity: "WARN",
        actor: { id: me.id, role: me.role || "CUSTOMER" },
      });
      db.exec("COMMIT");
    } catch {
      db.exec("ROLLBACK");
      err = "err_sys";
    }
  }

  if (err) return accountErrorResponse(request, "del_err", err);

  const res = new NextResponse(null, { status: 303, headers: { Location: "/" } });
  res.cookies.set(SID_COOKIE, "", {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 0,
  });
  return res;
}
