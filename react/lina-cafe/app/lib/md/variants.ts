import type { MdConfig } from "@/app/lib/master-child";

// src/pos/variants.c create_pos_variant/update_pos_variant — rows live in
// the /pos/products Variants child tab (product_id rides the create form's
// query string; no standalone page and no webc MD_Column list of its own, so
// `fields` mirrors the tab columns from products.c md_pos_variant_columns).
export const MD_VARIANTS: MdConfig = {
  table: "product_variants",
  title: "Variants",
  path: "/pos/variants",
  crudPath: "/pos/variants",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    { name: "variant_name", label: "Variant", display: true, required: true },
    { name: "sku", label: "SKU", display: true, required: true },
    { name: "price_delta", label: "\u0394 Price", display: true, num: true, required: true },
    { name: "attributes", label: "Attributes", display: true },
  ],
  children: [],
  // var_fields[] = { variant_name, sku } + var_opt_fields[] = { price_delta,
  // attributes, product_id }. create_pos_variant binds product_id last
  // (sql_fgsv); update_pos_variant never touches product_id.
  write: {
    singular: "pos_variant",
    fallback: "/pos_variants",
    required: ["variant_name", "sku"],
    optional: ["price_delta", "attributes", "product_id"],
    cols: ["variant_name", "sku", "price_delta", "attributes", "product_id"],
    numKeys: ["price_delta"],
    insertNull: ["attributes", "product_id"],
    updateCols: ["variant_name", "sku", "price_delta", "attributes"],
    softDelete: true,
  },
};
