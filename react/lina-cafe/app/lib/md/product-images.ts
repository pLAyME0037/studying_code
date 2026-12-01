import type { MdConfig } from "@/app/lib/master-child";

// src/pos/product_images.c create_product_image/update_product_image —
// rows live in the /pos/products Pictures child tab (product_id rides the
// form's query string; no standalone page, so `fields` mirrors the tab
// columns from products.c md_pos_picture_columns). kind choices =
// pim_kind_choices.
export const MD_PRODUCT_IMAGES: MdConfig = {
  table: "product_images",
  title: "Pictures",
  path: "/pos/product_images",
  crudPath: "/pos/product_images",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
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
  children: [],
  // pim_fields[] = { kind, image } + pim_opt_fields[] = { name, sort_order,
  // product_id }. create_product_image binds name/product_id via sql_fgsv
  // and sort_order via sql_num; update_product_image rewrites the four
  // display columns only (image keeps the stored file when the part is
  // empty).
  write: {
    singular: "product_image",
    fallback: "/pos_product_images",
    required: ["kind", "image"],
    optional: ["name", "sort_order", "product_id"],
    cols: ["kind", "image", "name", "sort_order", "product_id"],
    numKeys: ["sort_order"],
    insertNull: ["name", "product_id"],
    updateCols: ["kind", "image", "name", "sort_order"],
    softDelete: true,
  },
};
