import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

// src/pos/deliveries.c create_delivery/update_delivery + the
// md_pos_delivery_columns shape declared in src/pos/orders.c.
// Child-only module: the Delivery tab of /pos/orders owns every row, so
// webc registers write routes only (no standalone GET page).
export const MD_DELIVERIES: MdConfig = {
  table: "deliveries",
  title: "Delivery",
  path: "/pos/deliveries",
  crudPath: "/pos/deliveries",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  // md_pos_delivery_columns
  fields: [
    {
      name: "driver_staff_id",
      label: "Driver", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        // webc fk_label is an expression, not a staff column.
        optionsSql:
          "SELECT id, COALESCE((SELECT u.name FROM users u " +
          "WHERE u.id = staff.user_id), staff.id) FROM staff " +
          "WHERE deleted_at IS NULL ORDER BY COALESCE((SELECT u.name " +
          "FROM users u WHERE u.id = staff.user_id), staff.id) ASC;",
        table: "staff",
        labelCol:
          "COALESCE((SELECT u.name FROM users u WHERE u.id = staff.user_id), staff.id)",
      },
    },
    {
      name: "recipient",
      label: "Recipient", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
      style: "stack",
      boxKey: "Recipient",
      sub: [
        { name: "recipient_name", label: "Name", flags: MdCol.TEXT | MdCol.REQUIRED },
        { name: "recipient_phone", label: "Phone", flags: MdCol.TEXT | MdCol.REQUIRED },
        { name: "delivery_address", label: "Address", flags: MdCol.TEXT | MdCol.REQUIRED },
      ],
    },
    {
      name: "delivery",
      label: "Delivery", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
      style: "stack",
      boxKey: "Delivery",
      sub: [
        { name: "delivery_status", label: "Status", flags: MdCol.TEXT | MdCol.REQUIRED },
        { name: "delivery_cost", label: "Cost", flags: MdCol.NUM | MdCol.REQUIRED },
      ],
    },
  ],
  children: [],
  // SERVE_CREATE/SERVE_UPDATE(pos_deliveries, delivery, dl_fields,
  // dl_opt_fields) + SERVE_SOFT_DELETE(pos_deliveries, delivery).
  write: {
    singular: "delivery",
    fallback: "/pos_deliveries",
    required: [
      "recipient_name",
      "recipient_phone",
      "delivery_address",
      "delivery_status",
      "delivery_cost",
      "driver_staff_id",
    ],
    optional: ["order_id", "delivery_metadata", "dispatched_at", "delivered_at"],
    // create_delivery's bind order = the INSERT column list.
    cols: [
      "order_id",
      "driver_staff_id",
      "delivery_status",
      "recipient_name",
      "recipient_phone",
      "delivery_address",
      "delivery_cost",
      "dispatched_at",
      "delivered_at",
      "delivery_metadata",
    ],
    numKeys: ["delivery_cost"],
    // sql_fgsv binds: "" -> NULL.
    insertNull: [
      "order_id",
      "driver_staff_id",
      "dispatched_at",
      "delivered_at",
      "delivery_metadata",
    ],
    // create_delivery: an empty status stores "pending" on insert only.
    defaults: { delivery_status: "pending" },
    // update_delivery never rewrites dispatched_at/delivered_at/
    // delivery_metadata/order_id.
    updateCols: [
      "driver_staff_id",
      "delivery_status",
      "recipient_name",
      "recipient_phone",
      "delivery_address",
      "delivery_cost",
    ],
    softDelete: true,
  },
};
