import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import { db } from "@/app/lib/db";
import {
  auditActor,
  auditLog,
  auditRequestFromNext,
  auditSnapshot,
} from "@/app/lib/audit";
import { errorPage, formText, redirect302 } from "@/app/lib/crud";
import { moveStockLedger } from "@/app/lib/stock-flow";

// POST /pos/ledger/create — webc_pos src/pos/ledger.c serve_pos_ledger_create.
// stock_ledger rows are created from the /pos/stocks child tab (stock_id rides
// the form/query string). The posted change is a delta, not a fact:
// balance_after is computed from live inventory_stocks and the quantity moves
// with it through the stock_move funnel (webc ledger.c / stock_flow.c), so
// the append-only ledger and stock can never disagree.
//
// ldg_fields: reference_type (required, first non-empty), reference_id
// (required key, may be empty), quantity_change (required key; webc alias
// qty_change_milli accepted), balance_after (required key, ignored/computed),
// created_by (optional), stock_id (optional body -> query string).
export async function POST(request: NextRequest): Promise<Response> {
  const form = await request.formData();
  const sp = request.nextUrl.searchParams;

  const refType = formText(form, "reference_type");
  const refId = formText(form, "reference_id");
  const qtyReal = formText(form, "quantity_change");
  const qtyMilli = formText(form, "qty_change_milli");
  const balReal = formText(form, "balance_after");
  const balMilli = formText(form, "balance_after_milli");
  if (
    refType === null ||
    refId === null ||
    (qtyReal === null && qtyMilli === null) ||
    (balReal === null && balMilli === null)
  ) {
    return errorPage(400, "400 Bad Request");
  }
  // Only the first required field must be non-empty (SERVE_CREATE).
  if (refType.length === 0) return errorPage(400, "400 Bad Request");

  const optional = (key: string): string => {
    const v = formText(form, key);
    if (v !== null && v.length > 0) return v;
    return sp.get(key) ?? "";
  };
  const stockId = optional("stock_id");
  if (stockId.length === 0) return errorPage(500, "500 Internal Server Error");
  const bodyCreatedBy = optional("created_by");

  let deltaMilli = 0;
  if (qtyReal !== null && qtyReal.length > 0) {
    const n = Number(qtyReal);
    if (Number.isFinite(n)) deltaMilli = Math.round(n * 1000);
  } else if (qtyMilli !== null && qtyMilli.length > 0) {
    const n = Number.parseInt(qtyMilli, 10);
    if (Number.isFinite(n)) deltaMilli = n;
  }

  const actor = await auditActor();
  const reqInfo = auditRequestFromNext(request);
  const ledgerId = randomUUID();
  const reason = formText(form, "reason") ?? "";

  db.exec("BEGIN IMMEDIATE");
  try {
    const res = moveStockLedger({
      ledgerId,
      stockId,
      deltaMilli,
      refType,
      refId,
      createdBy: bodyCreatedBy || actor.id,
    });
    if (!res.success) {
      db.exec("ROLLBACK");
      return errorPage(500, "500 Internal Server Error");
    }
    auditLog({
      request: reqInfo,
      table: "stock_ledger",
      recordId: ledgerId,
      action: "INSERT",
      newValues: auditSnapshot("stock_ledger", ledgerId),
      reason,
      actor,
    });
    db.exec("COMMIT");
  } catch {
    try {
      db.exec("ROLLBACK");
    } catch {
      /* already rolled back */
    }
    return errorPage(500, "500 Internal Server Error");
  }
  return redirect302(request, "/pos_ledger");
}

export function GET(): Response {
  return errorPage(404, "404 Not Found");
}
