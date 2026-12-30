import type { MdChoice, MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

// src/pos/alerts.c md_alerts_columns + serve_pos_alerts +
// create_alert/update_alert/soft_delete_alert.
//
// The flags composite is MD_STACK("Status", MD_CHOICE(is_seen), MD_CHOICE
// (is_sent)) over two MD_CHOICE 0/1 columns; each option stores/sends its
// own digit (webc choice strings ARE the stored values, no CASE needed).
// raw_payload is COL_TYPE_TEXTAREA in webc (plain text input here).
const FLAG_CHOICES: MdChoice[] = ["0", "1"];

export const MD_ALERTS: MdConfig = {
  table: "system_alerts",
  title: "Alerts",
  path: "/pos/alerts",
  crudPath: "/pos/alerts",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    {
      name: "user_id",
      label: "User", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        // users.name is the 0003 GENERATED TRIM(first..last) label.
        optionsSql:
          "SELECT id, name FROM users WHERE deleted_at IS NULL ORDER BY name ASC;",
        table: "users",
        labelCol: "name",
      },
    },
    {
      name: "order_id",
      label: "Order", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        optionsSql:
          "SELECT id, order_number FROM orders WHERE deleted_at IS NULL ORDER BY order_number ASC;",
        table: "orders",
        labelCol: "order_number",
      },
    },
    { name: "alert_type", label: "Type", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    {
      name: "status",
      label: "Status", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
      style: "stack",
      boxKey: "Status",
      sub: [
        {
          name: "is_seen",
          label: "Seen", flags: MdCol.TEXT | MdCol.REQUIRED | MdCol.CHECKBOX,
          choices: FLAG_CHOICES,
        },
        {
          name: "is_sent",
          label: "Sent", flags: MdCol.TEXT | MdCol.REQUIRED | MdCol.CHECKBOX,
          choices: FLAG_CHOICES,
        },
      ],
    },
    { name: "raw_payload", label: "Payload", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
  ],
  children: [],
  // alerts.c alrt_fields/alrt_opt_fields + create_alert bind order
  // (user, order, type, payload, seen, sent); update_alert SETs type,
  // payload, user, order, seen, sent — hence updateCols/updateSql.
  write: {
    singular: "alert",
    fallback: "/pos_alerts",
    required: ["alert_type", "raw_payload"],
    optional: ["user_id", "order_id", "is_seen", "is_sent"],
    cols: ["user_id", "order_id", "alert_type", "raw_payload", "is_seen", "is_sent"],
    numKeys: ["is_seen", "is_sent"],
    insertNull: ["user_id", "order_id"],
    updateCols: ["alert_type", "raw_payload", "user_id", "order_id", "is_seen", "is_sent"],
    updateSql:
      "UPDATE system_alerts SET " +
      "alert_type = COALESCE(NULLIF(?, ''), alert_type), " +
      "raw_payload = COALESCE(NULLIF(?, ''), raw_payload), " +
      "user_id = COALESCE(NULLIF(?, ''), user_id), " +
      "order_id = COALESCE(NULLIF(?, ''), order_id), " +
      "is_seen = COALESCE(NULLIF(?, ''), is_seen), " +
      "is_sent = COALESCE(NULLIF(?, ''), is_sent) " +
      "WHERE id = ?;",
    softDelete: true,
  },
};
