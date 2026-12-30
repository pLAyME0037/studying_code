import { NextResponse, type NextRequest } from "next/server";
import { db } from "@/app/lib/db";
import { SID_COOKIE, activeSession, getSessionUser } from "@/app/lib/auth";
import { auditLog, auditRequestFromNext } from "@/app/lib/audit";

// GET + POST /logout — webc_pos serve_auth_logout: drop this session AND
// every session of the browser's switch_group (a logout signs the whole
// browser out), clear the cookie, 303 to the storefront.
async function logout(request: NextRequest): Promise<Response> {
  const active = await activeSession();
  if (active) {
    const me = await getSessionUser();
    auditLog({
      request: auditRequestFromNext(request),
      table: "sessions",
      recordId: active.sid,
      action: "DELETE",
      severity: "WARN",
      actor: { id: me?.id ?? "", role: me?.role ?? "" },
    });
    db.prepare(
      "DELETE FROM user_sessions WHERE id = ? OR switch_group = ?;",
    ).run(active.sid, active.group);
  }

  const res = new NextResponse(null, {
    status: 303,
    headers: { Location: "/" },
  });
  res.cookies.set(SID_COOKIE, "", {
    path: "/",
    httpOnly: true,
    sameSite: "lax",
    maxAge: 0,
  });
  return res;
}

export async function GET(request: NextRequest): Promise<Response> {
  return logout(request);
}

export async function POST(request: NextRequest): Promise<Response> {
  return logout(request);
}
