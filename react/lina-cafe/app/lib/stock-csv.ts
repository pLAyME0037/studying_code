import { db, queryOne, queryAll } from "./db";

// RFC4180 CSV quoting: wrap when value carries comma, quote, or newline
function csvQuote(value: string): string {
  if (!value.includes(",") && !value.includes('"') && !value.includes("\n")) {
    return value;
  }
  return `"${value.replace(/"/g, '""')}"`;
}

// Export all inventory stocks as CSV
export async function exportStockCsv(): Promise<string> {
  const rows = await queryAll<{
    id: string | null;
    sku: string | null;
    name: string | null;
    category: string | null;
    location: string | null;
    quantity: number | null;
    unit_cost_khr: number | null;
    variant_id: string | null;
    variant_name: string | null;
  }>(`
    SELECT 
      s.id,
      p.sku,
      p.name,
      c.name AS category,
      s.org_unit_id,
      ou.ou_name AS location,
      s.quantity,
      p.cost_price AS unit_cost_khr,
      s.variant_id,
      v.variant_name
    FROM inventory_stocks s
    JOIN products p ON s.product_id = p.id
    JOIN categories c ON p.category_id = c.id
    LEFT JOIN org_units ou ON s.org_unit_id = ou.id
    LEFT JOIN product_variants v ON s.variant_id = v.id
    WHERE s.deleted_at IS NULL
    ORDER BY s.id DESC
  `);

  const lines = ["id,sku,name,category,location,quantity,unit_cost_khr,variant_id,variant_name"];
  for (const row of rows) {
    const line = [
      row.id ?? "",
      row.sku ?? "",
      row.name ?? "",
      row.category ?? "",
      row.location ?? "",
      String(row.quantity ?? 0),
      String(row.unit_cost_khr ?? 0),
      row.variant_id ?? "",
      row.variant_name ?? "",
    ].map(csvQuote).join(",");
    lines.push(line);
  }
  return lines.join("\n");
}

// Export stock movements from the append-only stock_ledger within a date
// range (webc_pos serve_pos_stocks_movements_csv). lina-cafe stores REAL
// quantities rather than milli-units.
export async function exportStockMovementsCsv(
  fromDate: string,
  toDate: string,
): Promise<string> {
  const conds = ["l.deleted_at IS NULL"];
  const args: string[] = [];
  if (fromDate) {
    conds.push("substr(l.created_at, 1, 10) >= ?");
    args.push(fromDate);
  }
  if (toDate) {
    conds.push("substr(l.created_at, 1, 10) <= ?");
    args.push(toDate);
  }
  const rows = await queryAll<{
    created_at: string | null;
    stock_id: string | null;
    sku: string | null;
    reference_type: string | null;
    reference_id: string | null;
    quantity_change: number | null;
    balance_after: number | null;
    note: string | null;
  }>(
    `
    SELECT l.created_at, l.stock_id, p.sku, l.reference_type,
           COALESCE(l.reference_id, '') AS reference_id,
           l.quantity_change, l.balance_after, COALESCE(l.note, '') AS note
    FROM stock_ledger l
    JOIN inventory_stocks s ON s.id = l.stock_id
    LEFT JOIN products p ON p.id = s.product_id
    WHERE ${conds.join(" AND ")}
    ORDER BY l.created_at DESC, l.id DESC
  `,
    ...args,
  );

  const lines = [
    "created_at,stock_id,sku,reference_type,reference_id," +
      "quantity_change,balance_after,note",
  ];
  for (const row of rows) {
    const line = [
      row.created_at ?? "",
      row.stock_id ?? "",
      row.sku ?? "",
      row.reference_type ?? "",
      row.reference_id ?? "",
      String(row.quantity_change ?? 0),
      String(row.balance_after ?? 0),
      row.note ?? "",
    ].map(csvQuote).join(",");
    lines.push(line);
  }
  return lines.join("\n");
}

// Import stocks from CSV data (array of rows matching the export format)
// Returns summary of import results
export async function importStocksFromCsv(
  csvRows: string[],
): Promise<{ 
  success: number; 
  failed: number; 
  errors: Array<{ row: number; error: string }>; 
}> {
  let success = 0;
  let failed = 0;
  const errors: Array<{ row: number; error: string }> = [];

  // RFC4180 CSV row parser
  function parseCsvRow(rowStr: string): string[] {
    const cells: string[] = [];
    let current = "";
    let inQuotes = false;
    for (let j = 0; j < rowStr.length; j++) {
      const ch = rowStr[j];
      if (ch === '"' && inQuotes && j + 1 < rowStr.length && rowStr[j + 1] === '"') {
        current += '"';
        j++;
      } else if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === "," && !inQuotes) {
        cells.push(current);
        current = "";
      } else {
        current += ch;
      }
    }
    cells.push(current);
    return cells;
  }

  for (let i = 1; i < csvRows.length; i++) { // skip header
    const cells = parseCsvRow(csvRows[i]);

    const [id, sku, , , location, qtyStr, , variantId, variantName] = cells;

    if (!id || !sku) {
      failed++;
      errors.push({ row: i, error: `Row ${id}: missing id or sku` });
      continue;
    }

    // Find or create org_unit by location name
    const orgUnitId = location
      ? queryOne<{ id: string }>(`SELECT id FROM org_units WHERE ou_name = ? LIMIT 1`, location)?.id
      : undefined;
    const product = queryOne<{ id: string }>(`SELECT id FROM products WHERE sku = ? AND deleted_at IS NULL LIMIT 1`, sku);

    if (!product) {
      failed++;
      errors.push({ row: i, error: `Row ${sku}: product not found` });
      continue;
    }

    // Find or create variant
    const variantIdValue = variantId;
    if (variantIdValue) {
      const existingVariant = queryOne<{ id: string }>(
        `SELECT id FROM product_variants WHERE id = ? AND product_id = ?`,
        variantIdValue, product.id,
      );
      if (!existingVariant) {
        // Create new variant
        db.prepare(
          `INSERT INTO product_variants (id, product_id, variant_name, sku, price_delta, attributes)
           VALUES (?, ?, ?, ?, 0, NULL)`,
        ).run(variantIdValue, product.id, variantName ?? sku, `${sku}-${variantIdValue.slice(0, 8)}`);
      }
    }

    // inventory_stocks.quantity is REAL; cost lives on products.cost_price / FIFO lots.
    const qty = qtyStr ? Number(qtyStr) : 0;
    if (!Number.isFinite(qty) || qty < 0) {
      failed++;
      errors.push({ row: i, error: `Row ${sku}: invalid quantity` });
      continue;
    }

    const existingStock = queryOne<{ id: string }>(
      `SELECT id FROM inventory_stocks WHERE product_id = ? AND org_unit_id IS ? AND variant_id IS ? AND deleted_at IS NULL`,
      product.id, orgUnitId ?? null, variantIdValue ?? null,
    );

    if (existingStock) {
      db.prepare(
        `UPDATE inventory_stocks SET quantity = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?`,
      ).run(qty, existingStock.id);
    } else {
      db.prepare(
        `INSERT INTO inventory_stocks (id, product_id, org_unit_id, variant_id, quantity) VALUES (?, ?, ?, ?, ?)`,
      ).run(id, product.id, orgUnitId ?? null, variantIdValue ?? null, qty);
    }

    success++;
  }

  return { success, failed, errors };
}