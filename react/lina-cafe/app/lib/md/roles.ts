import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

// src/pos/roles.c md_roles_columns + serve_pos_roles (children) +
// create_role/update_role/soft_delete_role/restore_role.
//
// create_role binds out of INSERT column order: fields[2] (org_unit_id)
// first, then fields[0] (role_code), fields[1] (role_name), fields[3]
// (description) — so `cols` is the INSERT bind order and the SQL keeps
// sql_fgsv's empty -> NULL (NULLIF) for the two nullable opt fields.
// update_role binds fields[0..3] in form order (role_code, role_name,
// org_unit_id, description), hence updateCols.
export const MD_ROLES: MdConfig = {
  table: "roles",
  title: "Roles",
  path: "/pos/roles",
  crudPath: "/pos/roles",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    { name: "role_code", label: "Code", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "role_name", label: "Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    {
      name: "org_unit_id",
      label: "Org", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        optionsSql:
          "SELECT id, ou_name FROM org_units WHERE deleted_at IS NULL ORDER BY ou_name ASC;",
        table: "org_units",
        labelCol: "ou_name",
      },
    },
    { name: "description", label: "Description", flags: MdCol.TEXT | MdCol.DISPLAY },
  ],
  children: [
    {
      table: "role_permissions",
      title: "Permissions",
      fkColumn: "role_id",
      fkLabel: "Role",
      fkCondition: null,
      crudPath: "/pos/role_permissions",
      softDelete: true,
      // roles.c md_role_permission_columns = permission FK + granted date;
      // the grant row has no id-code column of its own.
      codeField: null,
      columns: [
        {
          name: "permission_id",
          label: "Permission", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
          fk: {
            optionsSql:
              "SELECT id, perm_name FROM permissions WHERE deleted_at IS NULL ORDER BY perm_name ASC;",
            table: "permissions",
            labelCol: "perm_name",
          },
        },
        {
          name: "created_at",
          label: "Granted", flags: MdCol.DATE | MdCol.DISPLAY | MdCol.COMPUTED,
        },
      ],
      fkOptionsSql: "SELECT id, role_name FROM roles WHERE id = ?;",
      fkTable: "roles",
      fkLabelCol: "role_name",
    },
    {
      table: "user_roles",
      title: "Members",
      fkColumn: "role_id",
      fkLabel: "Role",
      fkCondition: null,
      // Same handlers as the /pos/users Roles tab, reached through the
      // opposite body/query split (/pos/role_members).
      crudPath: "/pos/role_members",
      softDelete: true,
      codeField: null,
      columns: [
        {
          name: "user_id",
          label: "User", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
          fk: {
            optionsSql:
              "SELECT id, name FROM users WHERE deleted_at IS NULL ORDER BY name ASC;",
            table: "users",
            labelCol: "name",
          },
        },
        {
          name: "created_at",
          label: "Linked", flags: MdCol.DATE | MdCol.DISPLAY | MdCol.COMPUTED,
        },
      ],
      fkOptionsSql: "SELECT id, role_name FROM roles WHERE id = ?;",
      fkTable: "roles",
      fkLabelCol: "role_name",
    },
  ],
  // roles.c rol_fields/rol_opt_fields + create_role/update_role bind order.
  write: {
    singular: "role",
    fallback: "/pos_roles",
    required: ["role_code", "role_name"],
    optional: ["org_unit_id", "description"],
    cols: ["org_unit_id", "role_code", "role_name", "description"],
    numKeys: [],
    insertSql:
      "INSERT INTO roles (org_unit_id, role_code, role_name, description) " +
      "VALUES (NULLIF(?, ''), ?, ?, NULLIF(?, ''));",
    updateCols: ["role_code", "role_name", "org_unit_id", "description"],
    softDelete: true,
  },
};

// role_permissions.c create_role_permission/update_role_permission: the
// grant row is the Permissions child tab of /pos/roles; role_id rides the
// query string (fgsv -> NULL on create), permission_id is the required
// body column. update re-points only the permission.
export const MD_ROLE_PERMISSIONS: MdConfig = {
  table: "role_permissions",
  title: "Permissions",
  path: "/pos/role_permissions",
  crudPath: "/pos/role_permissions",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    {
      name: "permission_id",
      label: "Permission", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, perm_name FROM permissions WHERE deleted_at IS NULL ORDER BY perm_name ASC;",
        table: "permissions",
        labelCol: "perm_name",
      },
    },
    {
      name: "created_at",
      label: "Granted", flags: MdCol.DATE | MdCol.DISPLAY | MdCol.COMPUTED,
    },
  ],
  children: [],
  write: {
    singular: "role_permission",
    fallback: "/pos_role_permissions",
    required: ["permission_id"],
    optional: ["role_id"],
    cols: ["role_id", "permission_id"],
    numKeys: [],
    insertSql:
      "INSERT INTO role_permissions (role_id, permission_id) VALUES (NULLIF(?, ''), ?);",
    updateCols: ["permission_id"],
    softDelete: true,
  },
};

// user_roles.c "---- /pos/role_members: the same link seen from /pos/roles":
// user_id is the required body column, role_id the query-string parent
// (sql_fgsv on create). update_role_member moves only user_id.
export const MD_ROLE_MEMBERS: MdConfig = {
  table: "user_roles",
  title: "Members",
  path: "/pos/role_members",
  crudPath: "/pos/role_members",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    {
      name: "user_id",
      label: "User", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, name FROM users WHERE deleted_at IS NULL ORDER BY name ASC;",
        table: "users",
        labelCol: "name",
      },
    },
    {
      name: "created_at",
      label: "Linked", flags: MdCol.DATE | MdCol.DISPLAY | MdCol.COMPUTED,
    },
  ],
  children: [],
  write: {
    singular: "role_member",
    fallback: "/pos_role_members",
    required: ["user_id"],
    optional: ["role_id"],
    cols: ["user_id", "role_id"],
    numKeys: [],
    insertSql:
      "INSERT INTO user_roles (user_id, role_id) VALUES (NULLIF(?, ''), NULLIF(?, ''));",
    updateCols: ["user_id"],
    softDelete: true,
  },
};
