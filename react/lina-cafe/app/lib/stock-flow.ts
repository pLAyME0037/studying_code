import { db, queryOne } from "./db";
import { fifoAvailableMilli, fifoTake } from "./fifo";
import { postJournal, type JournalLineInput } from "./journal";

// Stock movement reason types (matches webc_pos ref_type enum)
export type Stock_Reason =
  | "SALE"
  | "ADJUSTMENT"
  | "RETURN"
  | "TRANSFER"
  | "OPENING"
  | "ADJUST_IN";

export type Stock_Move_Result = {
  success: boolean;
  cost_khr: number; // signed total cost in KHR (negative = outbound)
  new_balance_milli: number;
  error?: string;
  ledger_id?: string;
};

function lotSourceType(
  reason: Stock_Reason,
): "GRN" | "OPENING" | "RETURN" | "ADJUST_IN" | "TRANSFER_IN" {
  switch (reason) {
    case "OPENING":
      return "OPENING";
    case "RETURN":
      return "RETURN";
    case "TRANSFER":
      return "TRANSFER_IN";
    default:
      return "ADJUST_IN";
  }
}

function journalSourceType(reason: Stock_Reason, cost: number): string {
  if (cost < 0) {
    return reason === "ADJUSTMENT" ? "STOCK_SHRINKAGE" : "INVENTORY_ADJUST";
  }
  return "INVENTORY_ADJUST";
}

/*
 * Record a stock movement (delta can be positive or negative, in milli-units).
 * inventory_stocks.quantity is REAL; milli = quantity * 1000. Every mutation
 * appends a stock_ledger row (the schema's immutable movement history),
 * consumes/creates FIFO cost lots, and posts the balanced journal entry in
 * the caller's transaction (webc_pos stock_flow.c stock_move_impl).
 */
export async function move_stock(
  org_unit_id: string,
  product_id: string,
  variant_id: string | null,
  delta_milli: number,
  reason: Stock_Reason,
  ref_id: string,
  unit_cost_khr: number,
  user_id?: string,
): Promise<Stock_Move_Result> {
  if (delta_milli === 0) {
    return { success: true, cost_khr: 0, new_balance_milli: 0 };
  }
  if (unit_cost_khr < 0) {
    return {
      success: false,
      cost_khr: 0,
      new_balance_milli: 0,
      error: "stock move: negative unit cost",
    };
  }

  const stock = queryOne<{ id: string; quantity: number }>(
    `SELECT id, quantity FROM inventory_stocks
     WHERE product_id = ? AND org_unit_id = ? AND variant_id IS ? AND deleted_at IS NULL
     ORDER BY id LIMIT 1`,
    product_id, org_unit_id, variant_id,
  );
  if (!stock) {
    return {
      success: false, cost_khr: 0, new_balance_milli: 0,
      error: "No inventory stock record found",
    };
  }

  const delta = delta_milli / 1000;
  const current = Number(stock.quantity ?? 0);
  const newBalance = current + delta;
  if (newBalance < -1e-9) {
    return {
      success: false, cost_khr: 0, new_balance_milli: 0,
      error: "Insufficient stock",
    };
  }

  // ---- cost of movement: FIFO lots first, product cost fallback --------
  let costKhr = 0;
  let consumeLots = false;
  if (delta_milli < 0) {
    const need = -delta_milli;
    if (fifoAvailableMilli(org_unit_id, product_id) >= need) {
      consumeLots = true;
      // fifoTake runs inside the transaction below, after BEGIN.
    } else {
      const p = queryOne<{ cost_price: number }>(
        `SELECT COALESCE(cost_price, 0) AS cost_price FROM products WHERE id = ?`,
        product_id,
      );
      const unitOut =
        unit_cost_khr > 0 ? unit_cost_khr : Math.round(Number(p?.cost_price ?? 0));
      costKhr = -Math.round((unitOut * need) / 1000);
    }
  } else if (unit_cost_khr > 0) {
    costKhr = Math.round((unit_cost_khr * delta_milli) / 1000);
  }

  // actor for journal (stock_ledger has no created_by in lina schema)
  let actor = user_id ?? "";
  if (!actor) {
    actor =
      queryOne<{ id: string }>(
        "SELECT id FROM users WHERE deleted_at IS NULL ORDER BY id LIMIT 1;",
      )?.id ?? "";
  }

  db.exec("BEGIN");
  try {
    if (consumeLots) {
      const take = fifoTake(org_unit_id, product_id, -delta_milli);
      if (!take.success) {
        throw new Error("stock move: could not consume FIFO lots");
      }
      costKhr = -take.totalCostKhr;
    }

    db.prepare(
      `UPDATE inventory_stocks
       SET quantity = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
    ).run(newBalance, stock.id);

    const ledgerId = (
      db
        .prepare(
          `INSERT INTO stock_ledger
           (stock_id, reference_type, reference_id, quantity_change, balance_after, note)
           VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
        )
        .get(
          stock.id,
          reason,
          ref_id || null,
          delta.toFixed(4),
          newBalance.toFixed(4),
          `${reason}${ref_id ? ` ${ref_id}` : ""}`,
        ) as { id: string } | undefined
    )?.id ?? "";

    // inbound with known cost: create the FIFO lot
    if (delta_milli > 0 && unit_cost_khr > 0) {
      db.prepare(
        `INSERT INTO stock_cost_lots
         (org_unit_id, product_id, variant_id, source_type, source_item_id,
          qty_received_milli, qty_remaining_milli, unit_cost_khr)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        org_unit_id,
        product_id,
        variant_id || null,
        lotSourceType(reason),
        ref_id || null,
        delta_milli,
        delta_milli,
        unit_cost_khr,
      );
    }

    // journal when money moved
    if (costKhr !== 0) {
      const amt = Math.abs(costKhr);
      let lines: JournalLineInput[];
      if (costKhr < 0) {
        lines = [
          { account_code: "COA_6510", is_debit: true, amount_khr: amt },
          { account_code: "COA_1200", is_debit: false, amount_khr: amt },
        ];
      } else {
        lines = [
          { account_code: "COA_1200", is_debit: true, amount_khr: amt },
          { account_code: "COA_2020", is_debit: false, amount_khr: amt },
        ];
      }
      if (actor) {
        const jr = postJournal({
          orgUnitId: org_unit_id,
          entryDate: new Date().toISOString().slice(0, 10),
          sourceType: journalSourceType(reason, costKhr),
          sourceId: ledgerId || ref_id || null,
          description: `Stock ${reason} ${stock.id}`,
          userId: actor,
          lines,
        });
        if (jr.status === "VIOLATION") {
          throw new Error("stock move journal: " + (jr.error ?? "violation"));
        }
        // NO_PERIOD is tolerated: movement stands, journal waits for a period.
      }
    }

    db.exec("COMMIT");
    return {
      success: true,
      cost_khr: costKhr,
      new_balance_milli: Math.round(newBalance * 1000),
      ledger_id: ledgerId || undefined,
    };
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* already rolled back */
    }
    return {
      success: false, cost_khr: 0, new_balance_milli: 0,
      error: e instanceof Error ? e.message : "stock move failed",
    };
  }
}

export type LedgerMoveInput = {
  ledgerId: string;
  stockId: string;
  deltaMilli: number;
  refType: string;
  refId: string;
  createdBy: string;
};

export type LedgerMoveResult = {
  success: boolean;
  error?: string;
  balanceAfterMilli?: number;
  lowStockAlert?: boolean;
};

// webc_pos stock_flow.c stock_move_impl / stock_move_with_id, used by the
// append-only /pos/ledger/create route. Runs inside the caller's transaction
// (no BEGIN/COMMIT here) so the ledger row, stock update, FIFO consumption,
// LOW_STOCK alert, journal entry and audit row are one atomic unit.
export function moveStockLedger(input: LedgerMoveInput): LedgerMoveResult {
  const { ledgerId, stockId, deltaMilli, refType, refId, createdBy } = input;
  if (!stockId || !refType || !ledgerId) {
    return { success: false, error: "stock move: missing stock or reason" };
  }
  // Nothing to move: same early return as webc (no ledger row for 0).
  if (deltaMilli === 0) {
    return { success: true, balanceAfterMilli: 0, lowStockAlert: false };
  }

  const stock = queryOne<{
    id: string;
    quantity: number;
    org_unit_id: string;
    product_id: string;
    variant_id: string | null;
    min_threshold: number;
  }>(
    `SELECT id, quantity, org_unit_id, product_id, variant_id, min_threshold
     FROM inventory_stocks WHERE id = ?`,
    stockId,
  );
  if (!stock?.id) {
    return { success: false, error: "stock move: stock row not found" };
  }

  const oldMilli = Math.round(Number(stock.quantity ?? 0) * 1000);
  const newMilli = oldMilli + deltaMilli;
  if (newMilli < 0) {
    return {
      success: false,
      error: "stock move: would take the quantity below zero",
    };
  }
  const newQty = newMilli / 1000;
  const minMilli = Math.round(Number(stock.min_threshold ?? 0) * 1000);

  // Cost of the movement: FIFO lots first, product cost fallback.
  let costKhr = 0;
  if (deltaMilli < 0) {
    const need = -deltaMilli;
    if (fifoAvailableMilli(stock.org_unit_id, stock.product_id) >= need) {
      const take = fifoTake(stock.org_unit_id, stock.product_id, need);
      if (!take.success) {
        return { success: false, error: "stock move: could not consume FIFO lots" };
      }
      costKhr = -take.totalCostKhr;
    } else {
      const prod = queryOne<{ cost_price: number }>(
        "SELECT COALESCE(cost_price, 0) AS cost_price FROM products WHERE id = ?",
        stock.product_id,
      );
      const unitOut = Math.round(Number(prod?.cost_price ?? 0));
      costKhr = -Math.round((unitOut * need) / 1000);
    }
  }

  // created_by (form body -> signed-in user -> first seeded user).
  let who = createdBy;
  if (!who) {
    who =
      queryOne<{ id: string }>(
        "SELECT id FROM users WHERE deleted_at IS NULL ORDER BY id LIMIT 1;",
      )?.id ?? "";
  }

  try {
    db.prepare(
      `UPDATE inventory_stocks
       SET quantity = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`,
    ).run(newQty, stockId);

    db.prepare(
      `INSERT INTO stock_ledger
       (id, stock_id, reference_type, reference_id, quantity_change,
        balance_after, note, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL,
               strftime('%Y-%m-%dT%H:%M:%fZ', 'now'),
               strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
    ).run(
      ledgerId,
      stockId,
      refType,
      refId || null,
      deltaMilli / 1000,
      newQty,
    );

    // Crossing the min threshold: one LOW_STOCK alert (stock_flow.c step 7).
    let raised = false;
    if (
      minMilli > 0 &&
      oldMilli > minMilli &&
      newMilli <= minMilli
    ) {
      db.prepare(
        `INSERT INTO system_alerts
         (user_id, order_id, alert_type, raw_payload)
         VALUES (NULL, NULL, 'LOW_STOCK', ?)`,
      ).run(
        JSON.stringify({
          stock_id: stockId,
          product_id: stock.product_id,
          quantity_milli: newMilli,
          min_threshold_milli: minMilli,
        }),
      );
      raised = true;
    }

    // Journal when money moved.
    if (costKhr !== 0) {
      if (!who) {
        throw new Error("stock move: no user to record the movement");
      }
      const amt = Math.abs(costKhr);
      const lines: JournalLineInput[] =
        costKhr < 0
          ? [
              { account_code: "COA_6510", is_debit: true, amount_khr: amt },
              { account_code: "COA_1200", is_debit: false, amount_khr: amt },
            ]
          : [
              { account_code: "COA_1200", is_debit: true, amount_khr: amt },
              { account_code: "COA_2020", is_debit: false, amount_khr: amt },
            ];
      const jr = postJournal({
        orgUnitId: stock.org_unit_id,
        entryDate: new Date().toISOString().slice(0, 10),
        sourceType:
          costKhr < 0 && refType === "SHRINKAGE"
            ? "STOCK_SHRINKAGE"
            : "INVENTORY_ADJUST",
        sourceId: ledgerId,
        description: `Stock ${refType} ${stockId}`,
        userId: who,
        lines,
      });
      if (jr.status === "VIOLATION") {
        throw new Error("stock move journal: " + (jr.error ?? "violation"));
      }
      // NO_PERIOD is tolerated: movement stands, journal waits for a period.
    }

    return {
      success: true,
      balanceAfterMilli: newMilli,
      lowStockAlert: raised,
    };
  } catch (e) {
    return {
      success: false,
      error: e instanceof Error ? e.message : "stock move failed",
    };
  }
}

export async function get_stock_status(
  org_unit_id: string,
  product_id: string,
): Promise<{
  quantity_milli: number;
  unit_cost_khr: number;
  available_milli: number;
}> {
  const row = queryOne<{ quantity: number }>(
    `SELECT COALESCE(SUM(quantity), 0) AS quantity
     FROM inventory_stocks
     WHERE product_id = ? AND org_unit_id = ? AND deleted_at IS NULL`,
    product_id, org_unit_id,
  );
  const qtyMilli = Math.round(Number(row?.quantity ?? 0) * 1000);

  const costRow = queryOne<{ avg_cost: number }>(
    `SELECT COALESCE(
              SUM(unit_cost_khr * qty_remaining_milli) * 1.0 /
              NULLIF(SUM(qty_remaining_milli), 0), 0) AS avg_cost
     FROM stock_cost_lots
     WHERE product_id = ? AND org_unit_id = ? AND deleted_at IS NULL`,
    product_id, org_unit_id,
  );
  let unitCost = Math.round(Number(costRow?.avg_cost ?? 0));
  if (unitCost === 0) {
    const p = queryOne<{ cost_price: number }>(
      `SELECT COALESCE(cost_price, 0) AS cost_price FROM products WHERE id = ?`,
      product_id,
    );
    unitCost = Math.round(Number(p?.cost_price ?? 0));
  }

  return {
    quantity_milli: qtyMilli,
    unit_cost_khr: unitCost,
    available_milli: qtyMilli,
  };
}
