import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { db, queryAll, queryOne } from "@/app/lib/db";
import { getSessionUser } from "@/app/lib/auth";
import { devMode } from "@/app/lib/dev";
import { postJournal, type JournalLineInput } from "@/app/lib/journal";

// POST /pos/receive/<po>/confirm — webc_pos serve_pos_receive_confirm
// (receive.c). One transaction: validate every line, insert the GRN + its
// items, move stock (inventory_stocks + stock_ledger), create one FIFO
// cost lot per line, post ONE consolidated journal (DR 1200 Inventory /
// CR 2020 GRN Unbilled Clearing), and flip the PO status.
const RECEIVE_MAX_LINES = 64;

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function msgPage(status: number, msg: string): NextResponse {
  const html =
    `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">` +
    `<title>Receive Stock</title></head><body style="font-family:system-ui;padding:24px;max-width:760px;margin:0 auto">` +
    `<p style="color:#b91c1c;font-weight:600;margin-bottom:10px">${esc(msg)}</p>` +
    `<a style="color:#2563eb;font-weight:500" href="/pos/receive">Back</a>` +
    `</body></html>`;
  return new NextResponse(html, {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8" },
  });
}

type PoRow = {
  id: string;
  org_unit_id: string;
  vendor_id: string;
  status: string;
  po_number: string;
  vendor_name: string;
};

type PoItemRow = {
  id: string;
  product_id: string;
  variant_id: string;
  name: string;
  ordered_qty_milli: number;
  received_qty_milli: number;
  unit_cost_khr: number;
};

type RecvLine = {
  item_id: string;
  product_id: string;
  variant_id: string;
  product_name: string;
  qty: number;
  unit_cost_khr: number;
};

function parseQty(raw: string): { blank: boolean; invalid: boolean; qty: number } {
  const s = raw.trim();
  if (s === "") return { blank: true, invalid: false, qty: 0 };
  if (s.length > 15 || !/^\d+$/.test(s)) return { blank: false, invalid: true, qty: 0 };
  const n = Number(s);
  if (!Number.isSafeInteger(n)) return { blank: false, invalid: true, qty: 0 };
  return { blank: false, invalid: false, qty: n };
}

export async function POST(
  request: Request,
  ctx: { params: Promise<{ po: string }> },
) {
  if (!devMode()) {
    return new NextResponse("Not Found", { status: 404 });
  }
  const user = await getSessionUser();
  if (!user) {
    return new NextResponse("Unauthorized", { status: 401 });
  }
  const { po } = await ctx.params;
  if (!po || po.length >= 64) return msgPage(400, "Invalid purchase order id.");

  const header = queryOne<PoRow>(
    "SELECT po.id, po.org_unit_id, po.vendor_id, po.status, po.po_number, " +
      "v.vendor_name FROM purchase_orders po " +
      "JOIN vendors v ON v.id = po.vendor_id WHERE po.id = ?;",
    po,
  );
  if (!header || !header.org_unit_id || !header.vendor_id) {
    return new NextResponse("Not Found", { status: 404 });
  }
  if (header.status !== "APPROVED" && header.status !== "PARTIAL_RECEIVED") {
    return msgPage(
      400,
      "This purchase order is not open for receiving (only APPROVED or " +
        "PARTIAL_RECEIVED orders can receive stock).",
    );
  }

  const form = await request.formData();
  const items = queryAll<PoItemRow>(
    "SELECT i.id, i.product_id, COALESCE(i.variant_id, '') AS variant_id, " +
      "p.name, i.ordered_qty_milli, i.received_qty_milli, i.unit_cost_khr " +
      "FROM purchase_order_items i JOIN products p ON p.id = i.product_id " +
      "WHERE i.po_id = ? ORDER BY i.id;",
    po,
  );

  // Parse + validate EVERY line before any write.
  const lines: RecvLine[] = [];
  for (const it of items) {
    if (!it.id || !it.product_id) continue;
    const raw = form.get(`recv_${it.id}`);
    const parsed = parseQty(typeof raw === "string" ? raw : "");
    if (parsed.blank) continue;
    if (parsed.invalid) {
      return msgPage(
        400,
        `Invalid quantity for ${it.name || it.id}: enter a whole number of ` +
          "milli-units (digits only).",
      );
    }
    if (parsed.qty === 0) continue;
    const ordered = Number(it.ordered_qty_milli ?? 0);
    const recvd = Number(it.received_qty_milli ?? 0);
    const remain = ordered - recvd;
    if (parsed.qty > remain) {
      return msgPage(
        400,
        `Cannot receive ${parsed.qty} of ${it.name || it.id}: only ${remain} ` +
          "remaining on this line.",
      );
    }
    if (lines.length >= RECEIVE_MAX_LINES) {
      return msgPage(
        400,
        "Too many lines on this purchase order to receive in one submission.",
      );
    }
    lines.push({
      item_id: String(it.id),
      product_id: String(it.product_id),
      variant_id: it.variant_id ? String(it.variant_id) : "",
      product_name: it.name ? String(it.name) : "",
      qty: parsed.qty,
      unit_cost_khr: Number(it.unit_cost_khr ?? 0),
    });
  }
  if (lines.length === 0) {
    return msgPage(
      400,
      "No quantities entered: enter at least one line's quantity to receive stock.",
    );
  }

  const grnId = randomUUID();
  const grnNo = `GRN-${new Date().toISOString().slice(2, 10).replace(/-/g, "")}-${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  const note = `GRN ${grnNo}`;
  const journalLines: JournalLineInput[] = [];

  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare(
      "INSERT INTO goods_receipts (id, org_unit_id, po_id, vendor_id, " +
        "grn_number, received_by) VALUES (?, ?, ?, ?, ?, ?);",
    ).run(grnId, header.org_unit_id, po, header.vendor_id, grnNo, user.id);

    for (const ln of lines) {
      // Stock row for (org, product[, variant]): prefer exact variant
      // match, fall back to the product's default/any row.
      const candidates = queryAll<{
        id: string;
        variant_id: string;
        quantity: number;
      }>(
        "SELECT id, COALESCE(variant_id, '') AS variant_id, quantity " +
          "FROM inventory_stocks WHERE org_unit_id = ? AND product_id = ? " +
          "AND deleted_at IS NULL;",
        header.org_unit_id,
        ln.product_id,
      );
      let stock = candidates.find((c) =>
        ln.variant_id ? c.variant_id === ln.variant_id : c.variant_id === "",
      );
      if (!stock) stock = candidates[0];
      if (!stock) {
        throw new Error(
          `No stock row for ${ln.product_name} in this branch: create the ` +
            "product's stock row before receiving.",
        );
      }

      const oldQty = Number(stock.quantity ?? 0);
      const delta = ln.qty / 1000;
      const newQty = oldQty + delta;
      db.prepare(
        "UPDATE inventory_stocks SET quantity = ? WHERE id = ?;",
      ).run(newQty, stock.id);
      db.prepare(
        "INSERT INTO stock_ledger (stock_id, reference_type, reference_id, " +
          "quantity_change, balance_after, note) " +
          "VALUES (?, 'GRN', ?, ?, ?, ?);",
      ).run(stock.id, grnId, delta.toFixed(4), newQty.toFixed(4), note);

      const grnItemId = randomUUID();
      db.prepare(
        "INSERT INTO goods_receipt_items (id, grn_id, po_item_id, product_id, " +
          "variant_id, received_qty_milli, unit_cost_khr) " +
          "VALUES (?, ?, ?, ?, ?, ?, ?);",
      ).run(
        grnItemId,
        grnId,
        ln.item_id,
        ln.product_id,
        ln.variant_id || null,
        ln.qty,
        ln.unit_cost_khr,
      );
      db.prepare(
        "INSERT INTO stock_cost_lots (org_unit_id, product_id, variant_id, " +
          "source_type, source_item_id, grn_item_id, qty_received_milli, " +
          "qty_remaining_milli, unit_cost_khr, received_at) " +
          "VALUES (?, ?, ?, 'GRN', ?, ?, ?, ?, ?, " +
          "strftime('%Y-%m-%dT%H:%M:%fZ', 'now'));",
      ).run(
        header.org_unit_id,
        ln.product_id,
        ln.variant_id || null,
        ln.item_id,
        grnItemId,
        ln.qty,
        ln.qty,
        ln.unit_cost_khr,
      );
      db.prepare(
        "UPDATE purchase_order_items SET received_qty_milli = " +
          "received_qty_milli + ? WHERE id = ?;",
      ).run(ln.qty, ln.item_id);

      const costKhr = Math.round((ln.unit_cost_khr * ln.qty) / 1000);
      if (costKhr > 0) {
        journalLines.push({
          account_code: "COA_1200",
          is_debit: true,
          amount_khr: costKhr,
          memo: note,
        });
        journalLines.push({
          account_code: "COA_2020",
          is_debit: false,
          amount_khr: costKhr,
          memo: note,
        });
      }
    }

    if (journalLines.length > 0) {
      const today = new Date().toISOString().slice(0, 10);
      const jr = postJournal({
        orgUnitId: header.org_unit_id,
        entryDate: today,
        sourceType: "INVENTORY_ADJUST",
        sourceId: grnId,
        description: `GRN ${grnNo} ${header.vendor_name}`,
        userId: user.id,
        lines: journalLines,
      });
      if (jr.status === "VIOLATION") {
        throw new Error("Receipt journal: " + (jr.error ?? "violation"));
      }
      if (jr.status === "OK" && jr.id) {
        db.prepare(
          "UPDATE goods_receipts SET journal_entry_id = ? WHERE id = ?;",
        ).run(jr.id, grnId);
      }
      // NO_PERIOD: same tolerance as stock_move - the receipt stands and
      // the journal waits for a configured fiscal period.
    }

    const openRow = queryOne<{ n: number }>(
      "SELECT COUNT(*) AS n FROM purchase_order_items WHERE po_id = ? " +
        "AND received_qty_milli < ordered_qty_milli;",
      po,
    );
    const newStatus =
      Number(openRow?.n ?? 0) === 0 ? "RECEIVED" : "PARTIAL_RECEIVED";
    db.prepare("UPDATE purchase_orders SET status = ? WHERE id = ?;").run(
      newStatus,
      po,
    );
    db.exec("COMMIT");
  } catch (e) {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* already rolled back */
    }
    return msgPage(400, e instanceof Error ? e.message : "Could not receive stock.");
  }

  return new NextResponse(null, {
    status: 303,
    headers: { Location: `/pos/receive?po=${encodeURIComponent(po)}` },
  });
}
