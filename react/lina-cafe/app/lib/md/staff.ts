import type { MdConfig } from "@/app/lib/master-child";

// src/pos/staff.c md_staff_columns + serve_pos_staff (cash "Shifts" child)
// + create_staff_member/update_staff_member/soft_delete_staff_member
// (route.c registers create/update/delete/restore). Staff is a master
// table only — person names/phone/village live on the linked users row.
export const MD_STAFF: MdConfig = {
  table: "staff",
  title: "Staff",
  path: "/pos/staff",
  crudPath: "/pos/staff",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    // MD_FIELD("staff_code", "Code", COL_TYPE_TEXT, .nullable = false)
    { name: "staff_code", label: "Code", display: true, required: true },
    // MD_COMPOSITE("Name", style=stack, computed=1) whose one sub-column is
    // a read_sql scalar over the linked user. Kept named "name" so the
    // SELECT/search expression stays md_col_sql-identical; the composite
    // itself carries no webc name, so its box keys off the label.
    {
      name: "staff_name",
      label: "Name",
      display: true,
      style: "stack",
      computed: true,
      boxKey: "Name",
      sub: [
        {
          name: "name",
          label: "Name",
          sql: "(SELECT u.name FROM users u WHERE u.id = staff.user_id)",
        },
      ],
    },
    // MD_FK("user_id", "User", "users", "name", .nullable = false)
    {
      name: "user_id",
      label: "User",
      display: true,
      required: true,
      fk: {
        optionsSql:
          "SELECT id, name FROM users WHERE deleted_at IS NULL ORDER BY name ASC;",
        table: "users",
        labelCol: "name",
      },
    },
    // COL_TYPE_INPUT_SELECT fk-backed on org_units ("Org"): the cell shows
    // ou_name and the search matches id-or-label, exactly md_id_backed's
    // FK branch; md_col_load_options caps INPUT_SELECT at 200 suggestions.
    {
      name: "org_unit_id",
      label: "Org",
      display: true,
      required: true,
      inputSelect: true,
      fk: {
        optionsSql:
          "SELECT id, ou_name FROM org_units WHERE deleted_at IS NULL ORDER BY ou_name ASC LIMIT 200;",
        table: "org_units",
        labelCol: "ou_name",
      },
    },
    // MD_FK("staff_type_dict_id", "Role", "dictionaries", "label",
    //       .fk_where = "category = 'STAFF_TYPE'", .nullable = true)
    {
      name: "staff_type_dict_id",
      label: "Role",
      display: true,
      fk: {
        optionsSql:
          "SELECT id, label FROM dictionaries WHERE category = 'STAFF_TYPE' AND deleted_at IS NULL ORDER BY label ASC;",
        table: "dictionaries",
        labelCol: "label",
      },
    },
    // MD_FIELD("hire_date", "Hired", COL_TYPE_DATE, .nullable = true)
    { name: "hire_date", label: "Hired", display: true, date: true },
    // MD_FIELD("salary", "Salary", COL_TYPE_NUM, .nullable = true)
    { name: "salary", label: "Salary", display: true, num: true },
  ],
  children: [
    {
      // staff.c MD_ChildTab on cash ("Shifts") with md_shifts_child_columns
      // (shifts.c): staff_id is the child fk_column, so it is not a column.
      // crudPath /pos/shifts — those write routes live elsewhere.
      table: "cash",
      title: "Shifts",
      fkColumn: "staff_id",
      fkLabel: "Staff",
      fkCondition: null,
      crudPath: "/pos/shifts",
      softDelete: true,
      codeField: null,
      columns: [
        {
          name: "org_unit_id",
          label: "Org",
          display: true,
          required: true,
          fk: {
            optionsSql:
              "SELECT id, ou_name FROM org_units WHERE deleted_at IS NULL ORDER BY ou_name ASC;",
            table: "org_units",
            labelCol: "ou_name",
          },
        },
        { name: "status", label: "Status", display: true, required: true },
        {
          name: "cash",
          label: "Cash",
          display: true,
          style: "stack",
          boxKey: "Cash",
          sub: [
            { name: "opening_cash", label: "Opening", num: true, required: true },
            { name: "closing_cash", label: "Closing", num: true },
            { name: "expected_cash", label: "Expected", num: true },
          ],
        },
        { name: "notes", label: "Notes", display: true },
      ],
      fkOptionsSql: "SELECT id, staff_code FROM staff WHERE id = ?;",
      fkTable: "staff",
      fkLabelCol: "staff_code",
    },
  ],
  // stf_fields[] = { staff_code };
  // stf_opt_fields[] = { user_id, org_unit_id, staff_type_dict_id,
  //                      hire_date, salary }.
  // INSERT binds (user_id, org_unit_id, staff_code, staff_type_dict_id,
  // hire_date, salary), every non-code slot through sql_fgsv ("" -> NULL).
  // UPDATE's SET order is code, org, user, type, hire, salary — see
  // update_cols.
  write: {
    singular: "staff_member",
    fallback: "/pos_staff",
    required: ["staff_code"],
    optional: ["user_id", "org_unit_id", "staff_type_dict_id", "hire_date", "salary"],
    cols: ["user_id", "org_unit_id", "staff_code", "staff_type_dict_id", "hire_date", "salary"],
    numKeys: [],
    insertNull: ["user_id", "org_unit_id", "staff_type_dict_id", "hire_date", "salary"],
    updateCols: [
      "staff_code",
      "org_unit_id",
      "user_id",
      "staff_type_dict_id",
      "hire_date",
      "salary",
    ],
    softDelete: true,
  },
};
