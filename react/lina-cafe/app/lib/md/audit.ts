import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

// src/pos/audit.c md_audit_columns + serve_pos_audit: audit_logs is the
// system blame tracker (read_only, soft_delete 1; route.c registers GET
// only). Every admin mutation writes one row from app/lib/audit.ts with
// actor, role, request path, client IP, reason and before/after JSON. The
// per-column filter row filters by actor, action, table, severity, source,
// path, reason and timestamp.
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
      label: "User", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        optionsSql:
          "SELECT id, name FROM users WHERE deleted_at IS NULL ORDER BY name ASC;",
        table: "users",
        labelCol: "name",
      },
    },
    { name: "actor_role", label: "Role", flags: MdCol.TEXT | MdCol.DISPLAY },
    { name: "action", label: "Action", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "table_name", label: "Table", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "record_id", label: "Record", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    // MD_BADGE("Severity", MD_FIELD("severity", ...)) — red/amber/blue pill.
    {
      name: "severity",
      label: "Severity", flags: MdCol.COMPOSITE | MdCol.DISPLAY | MdCol.COMPUTED,
      style: "badge",
      boxKey: "severity",
      sub: [{ name: "severity", label: "Severity", flags: MdCol.TEXT }],
    },
    { name: "source", label: "Source", flags: MdCol.TEXT | MdCol.DISPLAY },
    { name: "ip", label: "IP", flags: MdCol.TEXT | MdCol.DISPLAY },
    { name: "request_path", label: "Path", flags: MdCol.TEXT | MdCol.DISPLAY },
    { name: "reason", label: "Reason", flags: MdCol.TEXT | MdCol.DISPLAY },
    // MD_DIFF("Before / After", old_values, new_values).
    {
      name: "changes",
      label: "Before / After", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
      style: "diff",
      boxKey: "Changes",
      sub: [
        { name: "old_values", label: "Before", flags: MdCol.TEXT },
        { name: "new_values", label: "After", flags: MdCol.TEXT },
      ],
    },
    // MD_FIELD("created_at", "Timestamp", COL_TYPE_DATE, .computed = 1)
    { name: "created_at", label: "Timestamp", flags: MdCol.DATE | MdCol.DISPLAY | MdCol.COMPUTED },
  ],
  children: [],
  write: null,
};
