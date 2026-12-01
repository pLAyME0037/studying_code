import type { MdConfig } from "@/app/lib/master-child";

// src/pos/permissions.c md_permissions_columns + serve_pos_permissions +
// create_permission/update_permission/soft_delete_permission.
// created_at is the real-but-unbound opt slot (SERVE_* needs a non-empty
// opt array under -pedantic) — extracted, never bound, so the column
// default applies on create and COALESCE keeps it on update.
export const MD_PERMISSIONS: MdConfig = {
  table: "permissions",
  title: "Permissions",
  path: "/pos/permissions",
  crudPath: "/pos/permissions",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    { name: "perm_code", label: "Code", display: true, required: true },
    { name: "perm_name", label: "Name", display: true, required: true },
    { name: "module_name", label: "Module", display: true, required: true },
    {
      name: "created_at",
      label: "Since",
      display: true,
      date: true,
      computed: true,
    },
  ],
  children: [],
  // permissions.c prm_fields/prm_opt_fields.
  write: {
    singular: "permission",
    fallback: "/pos_permissions",
    required: ["perm_code", "perm_name", "module_name"],
    optional: ["created_at"],
    cols: ["perm_code", "perm_name", "module_name"],
    numKeys: [],
    softDelete: true,
  },
};
