import type { MdConfig } from "@/app/lib/master-child";

// src/pos/products.c md_products_columns + serve_pos_products (Variants,
// Stock and Pictures child tabs) + create_product/update_product/
// soft_delete_product. One write config serves the master form and the
// Products rows under a category (the child form posts ?category_id=).
export const MD_PRODUCTS: MdConfig = {
  table: "products",
  title: "Products",
  path: "/pos/products",
  crudPath: "/pos/products",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    // MD_INPUT_SELECT("name", "Product Name", .nullable = false)
    { name: "name", label: "Product Name", display: true, inputSelect: true, required: true },
    {
      // MD_STACK("Codes", MD_FIELD sku, MD_FIELD barcode)
      name: "codes",
      label: "Codes",
      display: true,
      style: "stack",
      boxKey: "Codes",
      sub: [
        { name: "sku", label: "SKU", required: true },
        { name: "barcode", label: "Barcode" },
      ],
    },
    {
      // MD_STACK("Prices", base_price, cost_price, tax_rate) — all COL_TYPE_NUM
      name: "prices",
      label: "Prices",
      display: true,
      style: "stack",
      boxKey: "Prices",
      sub: [
        { name: "base_price", label: "Base Price", num: true, required: true },
        { name: "cost_price", label: "Cost Price", num: true, required: true },
        { name: "tax_rate", label: "Tax Rate", num: true, required: true },
      ],
    },
    {
      name: "category_id",
      label: "Category",
      display: true,
      required: true,
      fk: {
        optionsSql:
          "SELECT id, name FROM categories WHERE deleted_at IS NULL ORDER BY name ASC;",
        table: "categories",
        labelCol: "name",
      },
    },
    {
      // MD_FK("product_type_dict_id", "Type", "dictionaries", "label",
      //       .fk_where = "category = 'PRODUCT_TYPE'", .nullable = true)
      name: "product_type_dict_id",
      label: "Type",
      display: true,
      fk: {
        optionsSql:
          "SELECT id, label FROM dictionaries WHERE (category = 'PRODUCT_TYPE') " +
          "AND deleted_at IS NULL ORDER BY label ASC;",
        table: "dictionaries",
        labelCol: "label",
      },
    },
  ],
  children: [
    {
      // products.c child 1: product_variants / md_pos_variant_columns.
      table: "product_variants",
      title: "Variants",
      fkColumn: "product_id",
      fkLabel: "Product",
      fkCondition: null,
      crudPath: "/pos/variants",
      softDelete: true,
      codeField: null,
      columns: [
        { name: "variant_name", label: "Variant", display: true, required: true },
        { name: "sku", label: "SKU", display: true, required: true },
        { name: "price_delta", label: "\u0394 Price", display: true, num: true, required: true },
        { name: "attributes", label: "Attributes", display: true },
      ],
      fkOptionsSql: "SELECT id, name FROM products WHERE id = ?;",
      fkTable: "products",
      fkLabelCol: "name",
    },
    {
      // products.c child 2: inventory_stocks / md_pos_stock_child_columns.
      table: "inventory_stocks",
      title: "Stock",
      fkColumn: "product_id",
      fkLabel: "Product",
      fkCondition: null,
      crudPath: "/pos/stocks",
      softDelete: true,
      codeField: null,
      columns: [
        {
          name: "org_unit_id",
          label: "Org",
          display: true,
          required: true,
          fk: {
            optionsSql:
              "SELECT id, ou_name FROM org_units WHERE deleted_at IS NULL ORDER BY ou_name ASC;",
            table: "org_units",
            labelCol: "ou_name",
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
        { name: "quantity", label: "Qty", display: true, num: true, required: true },
      ],
      fkOptionsSql: "SELECT id, name FROM products WHERE id = ?;",
      fkTable: "products",
      fkLabelCol: "name",
    },
    {
      // products.c child 3: product_images / md_pos_picture_columns
      // (kind choices = pim_kind_choices).
      table: "product_images",
      title: "Pictures",
      fkColumn: "product_id",
      fkLabel: "Product",
      fkCondition: null,
      crudPath: "/pos/product_images",
      softDelete: true,
      codeField: null,
      columns: [
        {
          name: "kind",
          label: "Type",
          display: true,
          required: true,
          choices: ["MAIN", "GALLERY", "DETAIL", "PACKAGE"],
        },
        { name: "name", label: "Name", display: true },
        { name: "image", label: "Picture", display: true, img: true, required: true },
        { name: "sort_order", label: "Order", display: true, num: true, required: true },
      ],
      fkOptionsSql: "SELECT id, name FROM products WHERE id = ?;",
      fkTable: "products",
      fkLabelCol: "name",
    },
  ],
  // prd_fields[] = { name, sku } + prd_opt_fields[] = { barcode, base_price,
  // cost_price, tax_rate, category_id, product_type_dict_id };
  // create_product binds barcode/category_id/product_type_dict_id through
  // sql_fgsv (NULL when empty) and the three prices through sql_num (0).
  write: {
    singular: "product",
    fallback: "/pos_products",
    required: ["name", "sku"],
    optional: [
      "barcode",
      "base_price",
      "cost_price",
      "tax_rate",
      "category_id",
      "product_type_dict_id",
    ],
    cols: [
      "name",
      "sku",
      "barcode",
      "base_price",
      "cost_price",
      "tax_rate",
      "category_id",
      "product_type_dict_id",
    ],
    numKeys: ["base_price", "cost_price", "tax_rate"],
    insertNull: ["barcode", "category_id", "product_type_dict_id"],
    softDelete: true,
  },
};
