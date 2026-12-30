import { NextRequest, NextResponse } from "next/server";
import { getSessionUser } from "@/app/lib/auth";
import { db, queryOne } from "@/app/lib/db";
import { auditLog, auditRequestFromNext } from "@/app/lib/audit";
import { saveUploadedImage } from "@/app/lib/upload";
import { accountErrorResponse } from "@/app/lib/account-render";

// POST /account/update — webc_pos serve_auth_account_update
// (src/auth/auth.c). URL-encoded or multipart; self-service profile edit.
type Cur = {
  first_name: string;
  last_name: string;
  username: string;
  email: string;
  phone: string;
  gender: number | string | null;
  profile_pic: string;
  village_id: string;
};

function redirect303(location: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: location } });
}

function errorPage(status: number, text: string): NextResponse {
  return new NextResponse(text, {
    status,
    headers: { "content-type": "text/plain; charset=utf-8" },
  });
}

function parseGender(value: string): number {
  if (value === "MALE" || value === "1") return 1;
  if (value === "FEMALE" || value === "0") return 0;
  if (value === "NON" || value === "-1") return -1;
  return 1;
}

export async function POST(request: NextRequest): Promise<Response> {
  const me = await getSessionUser();
  if (!me) return redirect303("/login?next=/account");

  const form = await request.formData();
  const text = (key: string): string => {
    const v = form.get(key);
    return typeof v === "string" ? v : "";
  };
  const first_name = text("first_name");
  const last_name = text("last_name");
  const username = text("username");
  const email_in = text("email");
  const phone_in = text("phone");
  const gender_in = text("gender");
  const vill = text("village_id");

  const cur = queryOne<Cur>(
    "SELECT first_name, last_name, username, COALESCE(email,'') AS email, " +
      "phone, gender, COALESCE(profile_pic,'') AS profile_pic, " +
      "COALESCE(village_id,'') AS village_id " +
      "FROM users WHERE id = ? AND deleted_at IS NULL LIMIT 1;",
    me.id,
  );
  if (!cur) return redirect303("/login?next=/account");

  const email = email_in.length > 0 ? email_in : (cur.email ?? "");
  const phone = phone_in.length > 0 ? phone_in : (cur.phone ?? "");
  const vill_id = vill.length > 0 ? vill : (cur.village_id ?? "");
  const curGender =
    cur.gender === null || cur.gender === undefined ? 1 : Number(cur.gender);
  const gender = gender_in.length > 0 ? parseGender(gender_in) : curGender;

  let err = "";
  if (first_name.length === 0 || last_name.length === 0 || username.length === 0) {
    err = "err_fill";
  }
  if (!err) {
    const taken = (column: "username" | "email" | "phone", value: string) =>
      value.length > 0 &&
      !!queryOne<{ id: string }>(
        `SELECT id FROM users WHERE ${column} = ? AND id <> ? LIMIT 1;`,
        value,
        me.id,
      );
    if (taken("username", username) || taken("email", email) || taken("phone", phone)) {
      err = "err_taken";
    }
  }
  if (!err && vill.length > 0) {
    const v = queryOne<{ id: string }>(
      "SELECT id FROM villages WHERE id = ? AND deleted_at IS NULL LIMIT 1;",
      vill,
    );
    if (!v) err = "err_village";
  }

  let pic = cur.profile_pic ?? "";
  if (!err) {
    const pf = form.get("profile_pic");
    if (pf && typeof pf !== "string") {
      if (pf.size > 0) {
        const res = await saveUploadedImage(await pf.arrayBuffer());
        if (res.code === "too_large") return errorPage(413, "payload too large");
        if (res.code === "not_image") return errorPage(400, "not an image");
        if (res.code === "io") return errorPage(500, "upload failed");
        pic = res.url;
      }
    } else if (typeof pf === "string" && pf.length > 0) {
      return errorPage(400, "invalid profile_pic");
    }
  }

  if (!err) {
    try {
      db.prepare(
        "UPDATE users SET first_name = ?, last_name = ?, username = ?, " +
          "email = NULLIF(?, ''), phone = ?, gender = ?, " +
          "village_id = NULLIF(?, ''), profile_pic = NULLIF(?, ''), " +
          "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?;",
      ).run(first_name, last_name, username, email, phone, gender, vill_id, pic, me.id);
      auditLog({
        request: auditRequestFromNext(request),
        table: "users",
        recordId: me.id,
        action: "UPDATE",
        newValues: JSON.stringify({ self_service: true, username }),
        severity: "INFO",
        actor: { id: me.id, role: me.role || "CUSTOMER" },
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      err = /UNIQUE|constraint/i.test(msg) ? "err_taken" : "err_sys";
    }
  }

  if (err) return accountErrorResponse(request, "prof_err", err);
  return redirect303("/account");
}
