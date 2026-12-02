import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

// src/pos/config.c md_configs_columns + serve_pos_config +
// create_system_config/update_system_config/soft_delete_system_config.
// config_value / json_payload are nullable (sql_fgsv: empty -> NULL) while
// is_encrypted is a 0/1 numeric (sql_num: empty -> 0); created_at is the
// unbound opt slot and rides its column default.
export const MD_CONFIG: MdConfig = {
  table: "system_configs",
  title: "Configs",
  path: "/pos/config",
  crudPath: "/pos/config",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    { name: "config_key", label: "Key", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "config_value", label: "Value", flags: MdCol.TEXT | MdCol.DISPLAY },
    { name: "json_payload", label: "JSON", flags: MdCol.TEXT | MdCol.DISPLAY },
    { name: "is_encrypted", label: "Encrypted", flags: MdCol.NUM | MdCol.DISPLAY | MdCol.REQUIRED },
    {
      name: "created_at",
      label: "Since", flags: MdCol.DATE | MdCol.DISPLAY | MdCol.COMPUTED,
    },
  ],
  children: [],
  // config.c cfg_fields/cfg_opt_fields + create_system_config binders.
  write: {
    singular: "system_config",
    fallback: "/pos_config",
    required: ["config_key", "config_value", "json_payload", "is_encrypted"],
    optional: ["created_at"],
    cols: ["config_key", "config_value", "json_payload", "is_encrypted"],
    numKeys: ["is_encrypted"],
    insertNull: ["config_value", "json_payload"],
    softDelete: true,
  },
};
