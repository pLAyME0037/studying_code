import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, mintSession, verifyPassword, hashPassword } from "@/app/lib/auth";
import { randomUUID } from "node:crypto";
import { cookies } from "next/headers";
import { db, queryOne } from "@/app/lib/db";


export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  const form = await request.formData();
  const current_password = form.get("current_password")?.toString() ?? "";
  const new_password = form.get("new_password")?.toString() ?? "";
  const confirm_password = form.get("confirm_password")?.toString() ?? "";

  if (current_password.length === 0 || new_password.length === 0) {
    return NextResponse.json(
      { error: "fill all fields" },
      { status: 200 },
    );
  }

  if (new_password !== confirm_password) {
    return NextResponse.json(
      { error: "password mismatch" },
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

  const pwValid = verifyPassword(current_password, ph.password_hash);
  if (!pwValid) {
    return NextResponse.json(
      { error: "wrong current password" },
      { status: 200 },
    );
  }

  // Check password length (minimum 6)
  if (new_password.length < 6) {
    return NextResponse.json(
      { error: "password too short" },
      { status: 200 },
    );
  }

  // Create new hash
  const newSalt = randomUUID();
  const newHash = hashPassword(new_password, newSalt);

  await db.prepare(
    "UPDATE users SET password_hash = ? WHERE id = ?",
  ).run(newHash, user.id);

  // Re-mint session so old password is invalidated
  const sid = mintSession(user.id, "");

  // Set the cookie explicitly
  const resp = NextResponse.redirect("/account", 303);
  resp.cookies.set("webc_sid", sid, {
    httpOnly: true,
    sameSite: "lax" as const,
    path: "/",
    maxAge: 7 * 24 * 60 * 60,
  });
  return resp;
}
