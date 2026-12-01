import type { MdConfig } from "@/app/lib/master-child";

// src/pos/order_items.c create_order_item/update_order_item + the
// md_pos_order_item_columns shape declared in src/pos/orders.c.
// Child-only module: the Items tab of /pos/orders owns every row, so there
// is no standalone GET page (webc registers write routes only).
export const MD_ORDER_ITEMS: MdConfig = {
  table: "order_items",
  title: "Items",
  path: "/pos/order_items",
  crudPath: "/pos/order_items",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  // md_pos_order_item_columns
  fields: [
    {
      name: "product_id",
      label: "Product",
      display: true,
      required: true,
      fk: {
        optionsSql:
          "SELECT id, name FROM products WHERE deleted_at IS NULL ORDER BY name ASC;",
        table: "products",
        labelCol: "name",
      },
    },
    {
      name: "variant_id",
      label: "Variant",
      display: true,
      fk: {
        optionsSql:
          "SELECT id, variant_name FROM product_variants WHERE deleted_at IS NULL " +
          "ORDER BY variant_name ASC;",
        table: "product_variants",
        labelCol: "variant_name",
      },
    },
    {
      name: "line",
      label: "Line",
      display: true,
      style: "stack",
      boxKey: "Line",
      sub: [
        { name: "unit_price", label: "Unit", num: true, required: true },
        { name: "quantity", label: "Qty", num: true, required: true },
        { name: "total_line", label: "Total", num: true, required: true },
      ],
    },
  ],
  children: [],
  // SERVE_CREATE/SERVE_UPDATE(pos_order_items, order_item, oi_fields,
  // oi_opt_fields) + SERVE_SOFT_DELETE(pos_order_items, order_item).
  write: {
    singular: "order_item",
    fallback: "/pos_order_items",
    required: ["product_id", "variant_id", "unit_price", "quantity", "total_line"],
    optional: ["unit_cost", "discount_amount", "tax_amount", "order_id"],
    // create_order_item's bind order: order_id rides the optional block and
    // leads the INSERT column list.
    cols: [
      "order_id",
      "product_id",
      "variant_id",
      "unit_price",
      "unit_cost",
      "quantity",
      "discount_amount",
      "tax_amount",
      "total_line",
    ],
    numKeys: [
      "unit_price",
      "unit_cost",
      "quantity",
      "discount_amount",
      "tax_amount",
      "total_line",
    ],
    // sql_fgsv binds: "" -> NULL.
    insertNull: ["order_id", "variant_id"],
    // update_order_item never rewrites unit_cost/discount_amount/tax_amount.
    updateCols: ["product_id", "variant_id", "unit_price", "quantity", "total_line"],
    softDelete: true,
  },
};
