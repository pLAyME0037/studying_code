"use server";

// POST /pos/sale — src/pos/sale.c serve_pos_sale_post. One transaction
// builds the whole PAID cash sale: order row (staff + branch from the
// session), one order_items row per posted line, pooled stock decrements
// with a stock_ledger row each, and a COMPLETED CASH payment. Every money
// figure is re-derived from the database — the form only names units.
import { randomUUID } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSessionUser } from "@/app/lib/auth";
import { db } from "@/app/lib/db";
import { postJournal } from "@/app/lib/journal";
import { fifoAvailableMilli, fifoTake } from "@/app/lib/fifo";
import { formText } from "@/app/lib/crud";
import {
  auditLastInsertId,
  auditLog,
  auditRequestFromHeaders,
  auditSnapshot,
} from "@/app/lib/audit";

const SALE_MAX_LINES = 64;
const SALE_MAX_STOCK_ROWS = 16;

type Posted = { pid: string; vid: string; qty: number };
type Resolved = Posted & {
  unitPrice: number;
  unitCost: number;
  line: number;
};

type SaleState = { error: string };

function money(n: number): string {
  return n.toFixed(2);
}

export async function completeSale(
  _prev: SaleState,
  form: FormData,
): Promise<SaleState> {
  const user = await getSessionUser();
  const canSell =
    user !== null && user.staff_id !== "" && user.org_unit_id !== "";
  if (!canSell) return { error: "This account can't record a sale." };

  // Posted lines: line{i}_item ("pid" or "pid:vid") + line{i}_qty. The UI
  // leaves gaps after removing a line, so scan every index.
  const posted: Posted[] = [];
  for (let i = 0; i < SALE_MAX_LINES; ++i) {
    const item = formText(form, `line${i}_item`);
    if (item === null || item.length === 0) continue;
    const colon = item.indexOf(":");
    let pid = item;
    let vid = "";
    if (colon >= 0) {
      pid = item.slice(0, colon);
      vid = item.slice(colon + 1);
    }
    if (pid.length === 0) continue;
    const qtyRaw = formText(form, `line${i}_qty`);
    let qty = 1;
    if (qtyRaw !== null && qtyRaw.length > 0) qty = Number.parseFloat(qtyRaw);
    if (!(qty >= 1)) qty = 1;
    posted.push({ pid, vid, qty });
  }
  if (posted.length === 0) return { error: "Add at least one product." };

  // Resolve each line's unit price + cost from the DB (never trust the
  // form): unit_price = base_price + variant price_delta.
  const priceSql =
    "SELECT p.base_price, p.cost_price, COALESCE(v.price_delta, 0) AS delta " +
    "FROM products p " +
    "LEFT JOIN product_variants v ON v.id = ? AND v.product_id = p.id " +
    "WHERE p.id = ? AND p.deleted_at IS NULL;";
  const priceStmt = db.prepare(priceSql);
  const resolved: Resolved[] = [];
  let subtotal = 0;
  for (const line of posted) {
    const row = priceStmt.get(line.vid, line.pid) as
      | Record<string, unknown>
      | undefined;
    if (row === undefined) return { error: "Unknown product in the sale." };
    const base = Number(row.base_price ?? 0);
    const cost = Number(row.cost_price ?? 0);
    const delta = Number(row.delta ?? 0);
    const unitPrice = base + delta;
    const total = unitPrice * line.qty;
    resolved.push({ ...line, unitPrice, unitCost: cost, line: total });
    subtotal += total;
  }

  // Order row: session staff + org, customer NULL, PAID, delivery 0.
  const orderId = randomUUID();
  const orderNumber = `POS-${orderDate()}-${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  const subtotalText = money(subtotal);
  const reqInfo = auditRequestFromHeaders("/pos/sale", await headers());
  const actor = { id: user.id, role: user.role };

  db.exec("BEGIN");
  try {
    let cogsTotal = 0;
    try {
      db.prepare(
        "INSERT INTO orders (id, org_unit_id, staff_id, customer_id, " +
          "order_number, order_status_dict_id, subtotal, discount_amount, " +
          "tax_amount, delivery_fee, total_amount) " +
          "VALUES (?, ?, ?, NULL, ?, 'PAID', ?, 0, 0, 0, ?);",
      ).run(
        orderId,
        user.org_unit_id,
        user.staff_id,
        orderNumber,
        subtotalText,
        subtotalText,
      );
      auditLog({
        request: reqInfo,
        table: "orders",
        recordId: orderId,
        action: "INSERT",
        newValues: auditSnapshot("orders", orderId),
        actor,
      });
    } catch {
      throw new Error("Could not save the order.");
    }

    const itemStmt = db.prepare(
      "INSERT INTO order_items (order_id, product_id, variant_id, " +
        "unit_price, unit_cost, quantity, discount_amount, tax_amount, " +
        "total_line) VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?);",
    );
    const stockStmt = db.prepare(
      "SELECT id, quantity FROM inventory_stocks " +
        "WHERE product_id = ? AND deleted_at IS NULL " +
        "ORDER BY CASE WHEN org_unit_id = ? THEN 0 ELSE 1 END, id;",
    );
    const decStmt = db.prepare(
      "UPDATE inventory_stocks SET quantity = quantity - ? WHERE id = ?;",
    );
    const ledgerStmt = db.prepare(
      "INSERT INTO stock_ledger (stock_id, reference_type, " +
        "reference_id, quantity_change, balance_after, note) " +
        "VALUES (?, 'ORDER', ?, ?, ?, ?);",
    );

    for (const line of resolved) {
      try {
        itemStmt.run(
          orderId,
          line.pid,
          line.vid === "" ? null : line.vid,
          money(line.unitPrice),
          money(line.unitCost),
          money(line.qty),
          money(line.line),
        );
      } catch {
        throw new Error("Could not save a sale line.");
      }

      // Stock is pooled per product (variant rows included), preferring
      // this branch's rows — mirrors the e-shop checkout.
      const rows = stockStmt.all(line.pid, user.org_unit_id) as {
        id: string;
        quantity: number;
      }[];
      const capped = rows.slice(0, SALE_MAX_STOCK_ROWS);
      let avail = 0;
      for (const r of capped) avail += Number(r.quantity ?? 0);
      if (avail + 1e-9 < line.qty) {
        throw new Error("Not enough stock for a sale line.");
      }
      const qtyMilli = Math.round(line.qty * 1000);
      const fifoMode =
        qtyMilli > 0 &&
        fifoAvailableMilli(user.org_unit_id, line.pid) >= qtyMilli;
      let lineCogs = fifoMode
        ? 0
        : Math.round(line.unitCost * line.qty);
      let need = line.qty;
      for (const r of capped) {
        if (need <= 1e-9) break;
        const have = Number(r.quantity ?? 0);
        const take = have < need ? have : need;
        if (take <= 0) continue;
        const balance = have - take;
        if (fifoMode) {
          const consumed = fifoTake(
            user.org_unit_id,
            line.pid,
            Math.round(take * 1000),
          );
          if (!consumed.success) {
            throw new Error("Could not consume FIFO cost lots.");
          }
          lineCogs += consumed.totalCostKhr;
        }
        try {
          decStmt.run(take.toFixed(4), r.id);
        } catch {
          throw new Error("Could not adjust stock.");
        }
        try {
          ledgerStmt.run(
            r.id,
            orderId,
            `-${take.toFixed(4)}`,
            balance.toFixed(4),
            `POS ${orderNumber}`,
          );
        } catch {
          throw new Error("Could not record the stock ledger.");
        }
        need -= take;
      }
      cogsTotal += lineCogs;
    }

    // Cash payment for the total (so sales reports + finance see it).
    try {
      db.prepare(
        "INSERT INTO payments (order_id, payment_method_dict_id, " +
          "amount, payment_status) VALUES (?, 'CASH', ?, 'COMPLETED');",
      ).run(orderId, subtotalText);
      const payId = auditLastInsertId("payments");
      auditLog({
        request: reqInfo,
        table: "payments",
        recordId: payId ?? "",
        action: "INSERT",
        newValues: payId ? auditSnapshot("payments", payId) : null,
        actor,
      });
    } catch {
      throw new Error("Could not record the payment.");
    }

    // Sale journal: DR cash / CR revenue + FIFO COGS pair.
    const totalKhr = Math.round(subtotal);
    if (totalKhr > 0) {
      const lines = [
        { account_code: "COA_1010", is_debit: true, amount_khr: totalKhr },
        { account_code: "COA_4010", is_debit: false, amount_khr: totalKhr },
      ];
      if (cogsTotal > 0) {
        lines.push({ account_code: "COA_5010", is_debit: true, amount_khr: cogsTotal });
        lines.push({ account_code: "COA_1200", is_debit: false, amount_khr: cogsTotal });
      }
      const jr = postJournal({
        orgUnitId: user.org_unit_id,
        entryDate: new Date().toISOString().slice(0, 10),
        sourceType: "POS_SALE",
        sourceId: orderId,
        description: orderNumber,
        userId: user.id,
        lines,
      });
      if (jr.status === "VIOLATION") {
        throw new Error("Could not post the sale to the journal: " + (jr.error ?? ""));
      }
    }

    db.exec("COMMIT");
  } catch (e) {
    db.exec("ROLLBACK");
    if (e instanceof Error) return { error: e.message };
    return { error: "Could not save the sale." };
  }

  redirect("/pos/orders");
}

// POS-YYMMDD-<8 hex>, local time — sale.c's order_number format.
function orderDate(): string {
  const now = new Date();
  const yy = String(now.getFullYear() % 100).padStart(2, "0");
  const mm = String(now.getMonth() + 1).padStart(2, "0");
  const dd = String(now.getDate()).padStart(2, "0");
  return `${yy}${mm}${dd}`;
}
