import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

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
    { name: "perm_code", label: "Code", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "perm_name", label: "Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "module_name", label: "Module", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    {
      name: "created_at",
      label: "Since", flags: MdCol.DATE | MdCol.DISPLAY | MdCol.COMPUTED,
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
