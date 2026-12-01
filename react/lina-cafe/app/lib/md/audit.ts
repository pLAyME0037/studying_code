import type { MdConfig } from "@/app/lib/master-child";

// src/pos/audit.c md_audit_columns + serve_pos_audit: audit_logs is a
// read_only view (soft_delete 1) and route.c registers GET only, so no
// create form and no edit/delete/restore buttons render. Changes is an
// MD_STACK cell and created_at is a computed COL_TYPE_DATE.
export const MD_AUDIT: MdConfig = {
  table: "audit_logs",
  title: "Audit",
  path: "/pos/audit",
  crudPath: "/pos/audit",
  softDelete: true,
  readOnly: true,
  createOnly: false,
  fields: [
    // MD_FK("user_id", "User", "users", "name", .nullable = true) — users.name
    // is the 0003 GENERATED first_name || last_name column (not the login).
    {
      name: "user_id",
      label: "User",
      display: true,
      fk: {
        optionsSql:
          "SELECT id, name FROM users WHERE deleted_at IS NULL ORDER BY name ASC;",
        table: "users",
        labelCol: "name",
      },
    },
    { name: "table_name", label: "Table", display: true, required: true },
    { name: "record_id", label: "Record ID", display: true, required: true },
    { name: "action", label: "Action", display: true, required: true },
    // MD_STACK("Changes", MD_FIELD("old_values", "Before", COL_TYPE_TEXTAREA,
    // .nullable = true), MD_FIELD("new_values", "After", ...)).
    {
      name: "changes",
      label: "Changes",
      display: true,
      style: "stack",
      boxKey: "Changes",
      sub: [
        { name: "old_values", label: "Before" },
        { name: "new_values", label: "After" },
      ],
    },
    // MD_FIELD("created_at", "Timestamp", COL_TYPE_DATE, .computed = 1)
    { name: "created_at", label: "Timestamp", display: true, date: true, computed: true },
  ],
  children: [],
  write: null,
};
