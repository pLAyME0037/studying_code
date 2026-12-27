import { NextRequest, NextResponse } from "next/server";
import { getSessionUser, mintSession, browserGroup, verifyPassword, hashPassword } from "@/app/lib/auth";
import { cookies } from "next/headers";
import { db, queryOne } from "@/app/lib/db";
import { randomUUID } from "node:crypto";


export async function POST(request: NextRequest) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "unauthenticated" }, { status: 401 });
  }

  const form = await request.formData();
  const action = form.get("action")?.toString() ?? "";

  // ---- profile update -------------------------------------------------------
  if (action === "profile") {
    const first_name = form.get("first_name")?.toString();
    const last_name = form.get("last_name")?.toString();
    const username = form.get("username")?.toString();
    const email = form.get("email")?.toString();
    const phone = form.get("phone")?.toString();
    const gender = form.get("gender")?.toString();
    const village_id = form.get("village_id")?.toString();

    // Preserve empty optional fields (keep current values)
    const curEmail = user.email ?? "";
    const curPhone = user.phone ?? "";

    const newEmail = email !== undefined && email !== null ? email : curEmail;
    const newPhone = phone !== undefined && phone !== null ? phone : curPhone;

    // Uniqueness: exclude current row
    const existingUser = await queryOne<
      { id: string }
    >(
      "SELECT id FROM users WHERE username = ? AND deleted_at IS NULL AND id <> ?",
      [username, user.id],
    );
    if (existingUser) {
      return NextResponse.json(
        { error: "username taken" },
        { status: 200 },
      );
    }

    // Geo village update - validate village exists
    if (village_id !== undefined && village_id !== "") {
      const village = await queryOne<
        { id: string }
      >("SELECT id FROM villages WHERE id = ? AND deleted_at IS NULL", [village_id]);
      if (!village) {
        return NextResponse.json(
          { error: "invalid village" },
          { status: 200 },
        );
      }
    }

    // Build profile_pic: accept uploaded file or keep current
    let profile_pic = user.profile_pic ?? "";
    const profilePicFile = form.get("profile_pic") as File | null;
    if (profilePicFile && profilePicFile.size > 0) {
      // Validate file type/size
      const validTypes = ["image/jpeg", "image/png", "image/webp"];
      if (!validTypes.includes(profilePicFile.type)) {
        return NextResponse.json(
          { error: "invalid image type" },
          { status: 400 },
        );
      }
      if (profilePicFile.size > 1024 * 1024) {
        return NextResponse.json(
          { error: "image too large" },
          { status: 413 },
        );
      }
      // Save uploaded image - in production use proper upload handler
      // For now, keep current profile_pic
      profile_pic = user.profile_pic ?? "";
    } else if (profilePicFile && profilePicFile.size === 0) {
      // Empty profile_pic -> keep current (no change)
      profile_pic = user.profile_pic ?? "";
    }

    // Update user
    const updateSql =
      "UPDATE users SET first_name = ?, last_name = ?, username = ?, email = ?, phone = ?, profile_pic = ?, role = ? WHERE id = ?";
    await db.prepare(updateSql).run(
      first_name !== undefined ? first_name : user.name,
      last_name !== undefined ? last_name : user.last_name,
      username !== undefined ? username : user.username,
      newEmail,
      newPhone,
      profile_pic,
      gender !== undefined ? gender : "",
      user.id,
    );

    // Update session uid to match
    await mintSession(user.id, await browserGroup());

    const loc = new URL("/account", request.url);
    return NextResponse.redirect(loc, 303);
  }

  // ---- password change ------------------------------------------------------
  if (action === "password") {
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

    await db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
      newHash,
      user.id,
    );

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

  // ---- account deletion -----------------------------------------------------
  if (action === "delete") {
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

  return NextResponse.json({ error: "unknown action" }, { status: 400 });
}