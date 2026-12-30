import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

// src/pos/stocks.c md_stocks_columns + serve_pos_stocks (the Ledger child
// tab) + create_pos_stock/update_pos_stock/soft_delete_pos_stock. Rows are
// also created from the /pos/products Stock child tab (product_id rides the
// query string there).
export const MD_STOCKS: MdConfig = {
  table: "inventory_stocks",
  title: "Stock",
  path: "/pos/stocks",
  crudPath: "/pos/stocks",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    {
      name: "product_id",
      label: "Product", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, name FROM products WHERE deleted_at IS NULL ORDER BY name ASC;",
        table: "products",
        labelCol: "name",
      },
    },
    {
      name: "org_unit_id",
      label: "Location", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, ou_name FROM org_units WHERE deleted_at IS NULL ORDER BY ou_name ASC;",
        table: "org_units",
        labelCol: "ou_name",
      },
    },
    {
      name: "variant_id",
      label: "Variant", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        optionsSql:
          "SELECT id, variant_name FROM product_variants WHERE deleted_at IS NULL " +
          "ORDER BY variant_name ASC;",
        table: "product_variants",
        labelCol: "variant_name",
      },
    },
    { name: "quantity", label: "In Stock", flags: MdCol.NUM | MdCol.DISPLAY | MdCol.REQUIRED },
    {
      // MD_STACK("Thresholds", min_threshold, max_threshold) — both COL_TYPE_NUM
      name: "thresholds",
      label: "Thresholds", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
      style: "stack",
      boxKey: "Thresholds",
      sub: [
        { name: "min_threshold", label: "Min Alert", flags: MdCol.NUM | MdCol.REQUIRED },
        { name: "max_threshold", label: "Max Stock", flags: MdCol.NUM | MdCol.REQUIRED },
      ],
    },
  ],
  children: [
    {
      // stocks.c MD_ChildTab on stock_ledger / ledger.c ldg_fields.
      // Append-only history: no edit/delete (webc no_delete=1, soft_delete=0).
      // The add row posts the movement delta to POST /pos/ledger/create,
      // which computes balance_after from live stock through the stock_move
      // funnel (never trusts the form's balance).
      table: "stock_ledger",
      title: "Ledger",
      fkColumn: "stock_id",
      fkLabel: "Stock",
      fkCondition: null,
      crudPath: "/pos/ledger",
      softDelete: false,
      noDelete: true,
      codeField: null,
      columns: [
        { name: "reference_type", label: "Type", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
        { name: "reference_id", label: "Ref", flags: MdCol.TEXT | MdCol.DISPLAY },
        { name: "quantity_change", label: "Change", flags: MdCol.NUM | MdCol.DISPLAY | MdCol.REQUIRED },
        { name: "balance_after", label: "Balance", flags: MdCol.NUM | MdCol.DISPLAY | MdCol.REQUIRED },
      ],
      fkOptionsSql: "SELECT id, id FROM inventory_stocks WHERE id = ?;",
      fkTable: "inventory_stocks",
      fkLabelCol: "id",
      // Display-only shape for the child add form's scoped stock selector;
      // the dedicated /pos/ledger/create handler owns the actual write.
      write: {
        singular: "pos_ledger",
        fallback: "/pos_ledger",
        required: [
          "reference_type",
          "reference_id",
          "quantity_change",
          "balance_after",
        ],
        optional: ["created_by", "stock_id"],
        cols: [
          "reference_type",
          "reference_id",
          "quantity_change",
          "balance_after",
          "stock_id",
        ],
        numKeys: ["quantity_change", "balance_after"],
        softDelete: false,
      },
    },
  ],
  // stk_fields[] = { org_unit_id, variant_id, quantity } + stk_opt_fields[] =
  // { min_threshold, max_threshold, product_id }. create_pos_stock binds
  // org_unit_id first (the 400 guard), variant_id/product_id via sql_fgsv and
  // quantity/min/max via sql_num.
  write: {
    singular: "pos_stock",
    fallback: "/pos_stocks",
    required: ["org_unit_id", "variant_id", "quantity"],
    optional: ["min_threshold", "max_threshold", "product_id"],
    cols: [
      "org_unit_id",
      "variant_id",
      "quantity",
      "min_threshold",
      "max_threshold",
      "product_id",
    ],
    numKeys: ["quantity", "min_threshold", "max_threshold"],
    insertNull: ["variant_id", "product_id"],
    softDelete: true,
  },
};
