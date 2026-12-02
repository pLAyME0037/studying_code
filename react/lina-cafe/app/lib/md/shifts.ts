import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

// src/pos/shifts.c md_shifts_columns + serve_pos_shifts +
// create_cash_shift/update_cash_shift. The route is /pos/shifts but the
// table is `cash` (serve_pos_shifts table = "cash"). opened_at has a
// column default; closed_at and the optional cash figures arrive as
// missing opts -> NULL/0 on create and keep their values on update.
export const MD_SHIFTS: MdConfig = {
  table: "cash",
  title: "Shifts",
  path: "/pos/shifts",
  crudPath: "/pos/shifts",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  // md_shifts_columns, in order: org/staff FKs, status, the Cash stack,
  // notes.
  fields: [
    {
      name: "org_unit_id",
      label: "Branch", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, ou_name FROM org_units WHERE deleted_at IS NULL ORDER BY ou_name ASC;",
        table: "org_units",
        labelCol: "ou_name",
      },
    },
    {
      name: "staff_id",
      label: "Staff", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, staff_code FROM staff WHERE deleted_at IS NULL ORDER BY staff_code ASC;",
        table: "staff",
        labelCol: "staff_code",
      },
    },
    { name: "status", label: "Status", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    {
      // MD_STACK("Cash", …) — box key falls back to the label.
      name: "cash",
      label: "Cash", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
      style: "stack",
      boxKey: "Cash",
      sub: [
        { name: "opening_cash", label: "Opening Cash", flags: MdCol.NUM | MdCol.REQUIRED },
        { name: "closing_cash", label: "Closing Cash", flags: MdCol.NUM },
        { name: "expected_cash", label: "Expected Cash", flags: MdCol.NUM },
      ],
    },
    { name: "notes", label: "Notes", flags: MdCol.TEXT | MdCol.DISPLAY },
  ],
  children: [],
  // SERVE_CREATE/SERVE_UPDATE(pos_shifts, cash_shift, shf_fields,
  // shf_opt_fields) + SERVE_SOFT_DELETE(pos_shifts, cash_shift).
  write: {
    singular: "cash_shift",
    fallback: "/pos_shifts",
    required: ["org_unit_id", "status"],
    optional: [
      "staff_id",
      "closed_at",
      "opening_cash",
      "closing_cash",
      "expected_cash",
      "notes",
    ],
    // create_cash_shift's bind order = the INSERT column list.
    cols: [
      "org_unit_id",
      "staff_id",
      "status",
      "closed_at",
      "opening_cash",
      "closing_cash",
      "expected_cash",
      "notes",
    ],
    // sql_num binds: "" -> 0.
    numKeys: ["opening_cash"],
    // sql_fgsv binds: "" -> NULL.
    insertNull: [
      "staff_id",
      "closed_at",
      "closing_cash",
      "expected_cash",
      "notes",
    ],
    // create_cash_shift: fields[1].count ? fields[1] : "OPEN" — an empty
    // status stores "OPEN" at insert time only.
    defaults: { status: "OPEN" },
    softDelete: true,
  },
};
