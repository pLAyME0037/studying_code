import type { MdConfig } from "@/app/lib/master-child";

// src/pos/categories.c md_categories_columns + serve_pos_categories (the
// Products child tab) + create_category/update_category/soft_delete_category.
// The self-FK parent select mirrors MD_FK("parent_id", "Parent",
// "categories", "name", .nullable = true).
export const MD_CATEGORIES: MdConfig = {
  table: "categories",
  title: "Categories",
  path: "/pos/categories",
  crudPath: "/pos/categories",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    { name: "cat_code", label: "Code", display: true, required: true },
    { name: "name", label: "Name", display: true, required: true },
    {
      name: "parent_id",
      label: "Parent",
      display: true,
      fk: {
        optionsSql:
          "SELECT id, name FROM categories WHERE deleted_at IS NULL ORDER BY name ASC;",
        table: "categories",
        labelCol: "name",
      },
    },
    // webc COL_TYPE_DATE + .computed: rendered in the list, never a form
    // input (DATE is never required).
    { name: "created_at", label: "Created", display: true, date: true, computed: true },
  ],
  children: [
    {
      // categories.c MD_ChildTab on products with md_products_child_columns:
      // category_id arrives in the child create form's query string.
      table: "products",
      title: "Products",
      fkColumn: "category_id",
      fkLabel: "Category",
      fkCondition: null,
      crudPath: "/pos/products",
      softDelete: true,
      codeField: null,
      columns: [
        { name: "name", label: "Product", display: true, required: true },
        {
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
      ],
      fkOptionsSql: "SELECT id, name FROM categories WHERE id = ?;",
      fkTable: "categories",
      fkLabelCol: "name",
    },
  ],
  // cat_fields[] = { cat_code, name } + cat_opt_fields[] = { parent_id }
  // (parent_id bound through sql_fgsv, so empty stores NULL).
  write: {
    singular: "category",
    fallback: "/pos_categories",
    required: ["cat_code", "name"],
    optional: ["parent_id"],
    cols: ["cat_code", "name", "parent_id"],
    numKeys: [],
    insertNull: ["parent_id"],
    softDelete: true,
  },
};
