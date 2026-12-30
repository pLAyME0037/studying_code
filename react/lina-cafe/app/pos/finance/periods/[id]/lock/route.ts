import { NextResponse } from "next/server";
import { db, queryOne } from "@/app/lib/db";
import { getSessionUser } from "@/app/lib/auth";

// POST /pos/finance/periods/<id>/lock — 401 unauthenticated, 404 missing,
// 400 when DRAFT entries exist, idempotent for already locked/closed rows.
export async function POST(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const { id } = await ctx.params;
  if (!id || id.length >= 64) {
    return NextResponse.json({ error: "Invalid period id" }, { status: 400 });
  }
  const period = queryOne<{ id: string; status: string }>(
    "SELECT id, status FROM fiscal_periods WHERE id = ? AND deleted_at IS NULL;",
    id,
  );
  if (!period?.id) {
    return NextResponse.json({ error: "Period not found" }, { status: 404 });
  }
  const status = String(period.status).toUpperCase();
  if (status === "LOCKED" || status === "CLOSED") {
    return NextResponse.json({ ok: true, id, status, idempotent: true });
  }

  const draft = queryOne<{ n: number }>(
    "SELECT COUNT(*) AS n FROM journals WHERE fiscal_period_id = ? " +
      "AND status = 'DRAFT' AND deleted_at IS NULL;",
    id,
  );
  if (Number(draft?.n ?? 0) > 0) {
    return NextResponse.json(
      { error: "Cannot lock a period with DRAFT journal entries" },
      { status: 400 },
    );
  }

  try {
    db.prepare(
      "UPDATE fiscal_periods SET status = 'CLOSED', locked_by = ?, " +
        "locked_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), " +
        "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
        "WHERE id = ? AND status = 'OPEN';",
    ).run(user.id, id);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not lock period" },
      { status: 500 },
    );
  }
  return NextResponse.json({ ok: true, id, status: "CLOSED" });
}

export async function GET() {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: "/pos/finance/periods" },
  });
}
