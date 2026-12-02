import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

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
    { name: "cat_code", label: "Code", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "name", label: "Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    {
      name: "parent_id",
      label: "Parent", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        optionsSql:
          "SELECT id, name FROM categories WHERE deleted_at IS NULL ORDER BY name ASC;",
        table: "categories",
        labelCol: "name",
      },
    },
    // webc COL_TYPE_DATE + .computed: rendered in the list, never a form
    // input (DATE is never required).
    { name: "created_at", label: "Created", flags: MdCol.DATE | MdCol.DISPLAY | MdCol.COMPUTED },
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
        { name: "name", label: "Product", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
        {
          name: "codes",
          label: "Codes", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
          style: "stack",
          boxKey: "Codes",
          sub: [
            { name: "sku", label: "SKU", flags: MdCol.TEXT | MdCol.REQUIRED },
            { name: "barcode", label: "Barcode", flags: MdCol.TEXT },
          ],
        },
        {
          name: "prices",
          label: "Prices", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
          style: "stack",
          boxKey: "Prices",
          sub: [
            { name: "base_price", label: "Base Price", flags: MdCol.NUM | MdCol.REQUIRED },
            { name: "cost_price", label: "Cost Price", flags: MdCol.NUM | MdCol.REQUIRED },
            { name: "tax_rate", label: "Tax Rate", flags: MdCol.NUM | MdCol.REQUIRED },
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
