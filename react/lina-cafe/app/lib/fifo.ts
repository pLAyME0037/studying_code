import { db, queryOne, queryAll } from "./db";

// FIFO cost lots (stock_cost_lots) — synchronous over the shared SQLite
// connection. Quantities are milli-units (1000 = 1 unit), unit cost is
// whole KHR per unit.

export type FifoSequence = {
  lot_id: string;
  qty_milli: number;
  unit_cost_khr: number;
  total_cost_khr: number;
};

export type FifoTakeResult = {
  segments: FifoSequence[];
  totalCostKhr: number;
  remainingMilli: number;
  success: boolean;
  error?: string;
};

export function fifoAvailableMilli(
  orgUnitId: string,
  productId: string,
  variantId?: string | null,
): number {
  const row =
    variantId === undefined
      ? queryOne<{ total: number }>(
          "SELECT COALESCE(SUM(qty_remaining_milli), 0) AS total " +
            "FROM stock_cost_lots WHERE org_unit_id = ? AND product_id = ? " +
            "AND deleted_at IS NULL;",
          orgUnitId,
          productId,
        )
      : queryOne<{ total: number }>(
          "SELECT COALESCE(SUM(qty_remaining_milli), 0) AS total " +
            "FROM stock_cost_lots WHERE org_unit_id = ? AND product_id = ? " +
            "AND variant_id IS ? AND deleted_at IS NULL;",
          orgUnitId,
          productId,
          variantId,
        );
  return Math.round(Number(row?.total ?? 0));
}

export function fifoTake(
  orgUnitId: string,
  productId: string,
  needMilli: number,
  variantId?: string | null,
): FifoTakeResult {
  if (needMilli <= 0) {
    return { segments: [], totalCostKhr: 0, remainingMilli: 0, success: true };
  }

  const lots =
    variantId === undefined
      ? queryAll<{ id: string; qty_remaining_milli: number; unit_cost_khr: number }>(
          "SELECT id, qty_remaining_milli, unit_cost_khr " +
            "FROM stock_cost_lots WHERE org_unit_id = ? AND product_id = ? " +
            "AND deleted_at IS NULL AND qty_remaining_milli > 0 " +
            "ORDER BY received_at ASC, id ASC;",
          orgUnitId,
          productId,
        )
      : queryAll<{ id: string; qty_remaining_milli: number; unit_cost_khr: number }>(
          "SELECT id, qty_remaining_milli, unit_cost_khr " +
            "FROM stock_cost_lots WHERE org_unit_id = ? AND product_id = ? " +
            "AND variant_id IS ? AND deleted_at IS NULL AND qty_remaining_milli > 0 " +
            "ORDER BY received_at ASC, id ASC;",
          orgUnitId,
          productId,
          variantId,
        );

  const segments: FifoSequence[] = [];
  let left = needMilli;
  let totalCost = 0;
  for (const lot of lots) {
    if (left <= 0) break;
    const have = Number(lot.qty_remaining_milli ?? 0);
    const take = have < left ? have : left;
    if (take <= 0) continue;
    const cost = Math.round((Number(lot.unit_cost_khr ?? 0) * take) / 1000);
    segments.push({
      lot_id: String(lot.id),
      qty_milli: take,
      unit_cost_khr: Number(lot.unit_cost_khr ?? 0),
      total_cost_khr: cost,
    });
    totalCost += cost;
    left -= take;
  }
  if (left > 0) {
    return {
      segments: [],
      totalCostKhr: 0,
      remainingMilli: needMilli,
      success: false,
      error: "FIFO lots do not cover the requested quantity",
    };
  }
  const upd = db.prepare(
    "UPDATE stock_cost_lots SET qty_remaining_milli = qty_remaining_milli - ?, " +
      "updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') " +
      "WHERE id = ? AND qty_remaining_milli >= ?;",
  );
  for (const seg of segments) {
    upd.run(seg.qty_milli, seg.lot_id, seg.qty_milli);
  }
  return { segments, totalCostKhr: totalCost, remainingMilli: 0, success: true };
}
