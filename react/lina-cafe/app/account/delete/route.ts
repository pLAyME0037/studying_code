import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, verifyPassword } from "@/app/lib/auth";
import { db, queryOne } from "@/app/lib/db";

export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  const form = await request.formData();
  const password = form.get("password")?.toString() ?? "";

  if (password.length === 0) {
    return NextResponse.json(
      { error: "enter password" },
      { status: 200 },
    );
  }

  // Verify current password from DB
  const ph = await queryOne<
    { password_hash: string | null }
  >("SELECT password_hash FROM users WHERE id = ?", [user.id]);

  if (!ph?.password_hash) {
    return NextResponse.json(
      { error: "no password hash" },
      { status: 200 },
    );
  }

  const pwValid = verifyPassword(password, ph.password_hash);
  if (!pwValid) {
    return NextResponse.json(
      { error: "wrong password" },
      { status: 200 },
    );
  }

  // Soft delete the user
  await db.prepare(
    "UPDATE users SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?",
  ).run(user.id);

  // Clear the session cookie
  const resp = NextResponse.redirect("/", 303);
  resp.cookies.set("webc_sid", "", {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 0,
  });
  return resp;
}