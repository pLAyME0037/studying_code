// Storefront activity tracker (webc_pos src/shop/activity.c). Every visitor
// (anonymous included) carries a long-lived webc_vid device cookie set by
// proxy.ts; VIEW/CART_TOUCH/PURCHASE/REVIEW/LIKE writes land in
// customer_interactions with kind + raw_payload JSON. SQLite's 0014 triggers
// mirror the kind into customer_interaction_kinds. Admin mutations are
// audited separately in audit_logs (lib/audit.ts).
import { cookies } from "next/headers";
import { randomUUID } from "node:crypto";
import { db, queryOne } from "./db";
import { getSessionUser } from "./auth";

export const VISITOR_COOKIE = "webc_vid";

// customer_interactions.kind values (0014 interaction_kind_dicts).
export const SHOP_ACT = {
  REVIEW: 0,
  LIKE: 1,
  COMMENT: 2,
  CART_TOUCH: 3,
  VIEW: 4,
  SHARE: 5,
  PURCHASE: 6,
  CUSTOM: 7,
} as const;

const VISITOR_MAX_AGE = 365 * 24 * 60 * 60;
const VISITOR_RE = /^[A-Za-z0-9_-]{1,39}$/;

async function visitorId(): Promise<string> {
  const jar = await cookies();
  const existing = jar.get(VISITOR_COOKIE)?.value;
  if (existing && VISITOR_RE.test(existing)) return existing;
  const id = randomUUID();
  try {
    jar.set(VISITOR_COOKIE, id, {
      path: "/",
      httpOnly: true,
      sameSite: "lax",
      maxAge: VISITOR_MAX_AGE,
    });
  } catch {
    // RSC renders cannot set cookies; proxy.ts already minted it on the GET
    // that led here, so a transient id is enough for this write.
  }
  return id;
}

// Best-effort: tracking must never break a storefront write.
export async function shopActivity(
  kind: number,
  payload: Record<string, unknown>,
): Promise<void> {
  try {
    const user = await getSessionUser();
    const visitor = await visitorId();
    const customerId =
      user && user.id
        ? (queryOne<{ customer_id: string | null }>(
            "SELECT customer_id FROM users WHERE id = ?;",
            user.id,
          )?.customer_id ?? null)
        : null;
    db.prepare(
      "INSERT INTO customer_interactions " +
        "(id, user_id, customer_id, kind, raw_payload, visitor_id, source) " +
        "VALUES (?, ?, ?, ?, ?, ?, 'STORE');",
    ).run(
      randomUUID(),
      user && user.id ? user.id : null,
      customerId && customerId.length > 0 ? customerId : null,
      kind,
      JSON.stringify(payload),
      visitor,
    );
  } catch {
    // ignored on purpose
  }
}
