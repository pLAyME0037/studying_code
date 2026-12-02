import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";
import { MD_USERS } from "./users";

// src/pos/org.c md_org_columns + serve_pos_org (users child tab) +
// create_org_unit/update_org_unit/soft_delete_org_unit (route.c registers
// create/update/delete/restore). metadata is not a form column (JSON,
// stays NULL) and is never UPDATEd.
export const MD_ORG: MdConfig = {
  table: "org_units",
  title: "Org Units",
  path: "/pos/org",
  crudPath: "/pos/org",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    // MD_FIELD("ou_code", "Code", COL_TYPE_TEXT, .nullable = false)
    { name: "ou_code", label: "Code", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    // MD_FIELD("ou_name", "Name", COL_TYPE_TEXT, .nullable = false)
    { name: "ou_name", label: "Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    // MD_FK("ou_type_dict_id", "Type", "dictionaries", "label",
    //       .fk_where = "category = 'ORG_TYPE'", .nullable = true)
    {
      name: "ou_type_dict_id",
      label: "Type", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        optionsSql:
          "SELECT id, label FROM dictionaries WHERE category = 'ORG_TYPE' AND deleted_at IS NULL ORDER BY label ASC;",
        table: "dictionaries",
        labelCol: "label",
      },
    },
    // MD_FK("parent_id", "Parent", "org_units", "ou_name", .nullable = true)
    {
      name: "parent_id",
      label: "Parent", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        optionsSql:
          "SELECT id, ou_name FROM org_units WHERE deleted_at IS NULL ORDER BY ou_name ASC;",
        table: "org_units",
        labelCol: "ou_name",
      },
    },
  ],
  children: [
    {
      // org.c MD_ChildTab on users: columns = md_pos_users_columns (pos.c)
      // verbatim, already ported as MD_USERS.fields.
      table: "users",
      title: "Users",
      fkColumn: "org_unit_id",
      fkLabel: "Org",
      fkCondition: null,
      crudPath: "/pos/users",
      softDelete: true,
      codeField: null,
      columns: MD_USERS.fields,
      fkOptionsSql: "SELECT id, ou_name FROM org_units WHERE id = ?;",
      fkTable: "org_units",
      fkLabelCol: "ou_name",
    },
  ],
  // org_fields[] = { ou_code, ou_name };
  // org_opt_fields[] = { parent_id, ou_type_dict_id, metadata }.
  // INSERT binds (parent_id, ou_code, ou_name, ou_type_dict_id, metadata) —
  // parent/type/metadata through sql_fgsv ("" -> NULL); UPDATE drops
  // metadata (see update_cols).
  write: {
    singular: "org_unit",
    fallback: "/pos_org",
    required: ["ou_code", "ou_name"],
    optional: ["parent_id", "ou_type_dict_id", "metadata"],
    cols: ["parent_id", "ou_code", "ou_name", "ou_type_dict_id", "metadata"],
    numKeys: [],
    insertNull: ["parent_id", "ou_type_dict_id", "metadata"],
    updateCols: ["ou_code", "ou_name", "parent_id", "ou_type_dict_id"],
    softDelete: true,
  },
};
