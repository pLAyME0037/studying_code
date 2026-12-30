import { getSessionUser } from "@/app/lib/auth";
import { queryAll } from "@/app/lib/db";
import { AdminChrome } from "@/app/ui/admin-chrome";
import { SaleForm, type SaleUnit } from "./sale-form";

// GET /pos/sale — src/pos/sale.c serve_pos_sale + sale_load_units. The
// sellable list is one row per product variant, plus one for products with
// no variants; the page filters/totals client-side, the POST re-prices.
export const metadata = { title: "New sale" };
export const instant = false;

const UNIT_SQL =
  "SELECT p.id AS product_id, v.id AS variant_id, p.name AS name, " +
  "COALESCE(v.variant_name, '') AS variant_name, " +
  "COALESCE(v.sku, p.sku, '') AS unit_sku, p.sku AS product_sku, " +
  "COALESCE(p.barcode, '') AS barcode, COALESCE(c.name, '') AS category_name, " +
  "COALESCE(d.label, p.product_type_dict_id, '') AS type_label, " +
  "p.base_price + COALESCE(v.price_delta, 0) AS price " +
  "FROM products p " +
  "LEFT JOIN product_variants v ON v.product_id = p.id " +
  "AND v.deleted_at IS NULL " +
  "LEFT JOIN categories c ON c.id = p.category_id " +
  "AND c.deleted_at IS NULL " +
  "LEFT JOIN dictionaries d ON d.id = p.product_type_dict_id " +
  "AND d.deleted_at IS NULL " +
  "WHERE p.deleted_at IS NULL " +
  "ORDER BY p.name;";

function loadUnits(): SaleUnit[] {
  const rows = queryAll<Record<string, unknown>>(UNIT_SQL);
  const units: SaleUnit[] = [];
  for (const row of rows) {
    const pid = String(row.product_id ?? "");
    if (pid === "") continue;
    const vid = String(row.variant_id ?? "");
    const variantName = String(row.variant_name ?? "");
    let name = String(row.name ?? "");
    if (variantName !== "") name = `${name} \u2022 ${variantName}`;
    units.push({
      key: vid !== "" ? `${pid}:${vid}` : pid,
      name,
      sku: String(row.unit_sku ?? ""),
      psku: String(row.product_sku ?? ""),
      barcode: String(row.barcode ?? ""),
      cat: String(row.category_name ?? ""),
      type: String(row.type_label ?? ""),
      price: Number(row.price ?? 0),
    });
  }
  return units;
}

export default async function PosSalePage() {
  const user = await getSessionUser();
  const canSell =
    user !== null && user.staff_id !== "" && user.org_unit_id !== "";
  return (
    <AdminChrome title="New sale">
      <SaleForm canSell={canSell} units={canSell ? loadUnits() : []} />
    </AdminChrome>
  );
}
