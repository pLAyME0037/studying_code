import type { MdChoice, MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

// src/pos/pos.c md_pos_users_columns + serve_pos_users (children) +
// create_pos_user/update_pos_user. Status/gender store INTEGER enums; the
// read_sql CASE renders the label, the form posts the stored number (the
// webc form posts the label — same stored value, body differs; PLAN.md).
const STATUS_CHOICES: MdChoice[] = [
  { value: "1", label: "ACTIVE" },
  { value: "0", label: "INACTIVE" },
  { value: "-1", label: "SUSPENDED" },
];

const GENDER_CHOICES: MdChoice[] = [
  { value: "1", label: "MALE" },
  { value: "0", label: "FEMALE" },
  { value: "-1", label: "NON" },
];

export const MD_USERS: MdConfig = {
  table: "users",
  title: "Users",
  path: "/pos/users",
  crudPath: "/pos/users",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    {
      name: "user",
      label: "User", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
      style: "avatar",
      boxKey: "User",
      sub: [
        { name: "profile_pic", label: "Photo", flags: MdCol.IMG },
        { name: "first_name", label: "First Name", flags: MdCol.TEXT | MdCol.REQUIRED },
        { name: "last_name", label: "Last Name", flags: MdCol.TEXT | MdCol.REQUIRED },
        { name: "username", label: "Username", flags: MdCol.TEXT | MdCol.REQUIRED },
        {
          name: "status",
          label: "Status", flags: MdCol.TEXT,
          choices: STATUS_CHOICES,
          sql: "CASE status WHEN 1 THEN 'ACTIVE' WHEN 0 THEN 'INACTIVE' ELSE 'SUSPENDED' END",
        },
      ],
    },
    {
      name: "type_gender",
      label: "Type & Gender", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
      style: "stack",
      boxKey: "Type & Gender",
      sub: [
        {
          name: "gender",
          label: "Gender", flags: MdCol.TEXT,
          choices: GENDER_CHOICES,
          sql: "CASE gender WHEN 1 THEN 'MALE' WHEN 0 THEN 'FEMALE' ELSE 'NON' END",
        },
        {
          name: "user_type_dict_id",
          label: "Type", flags: MdCol.FK_SELECT | MdCol.REQUIRED,
          fk: {
            optionsSql:
              "SELECT id, label FROM dictionaries WHERE category = 'USER_TYPE' AND deleted_at IS NULL ORDER BY label ASC;",
            table: "dictionaries",
            labelCol: "label",
          },
        },
      ],
    },
    {
      name: "contact",
      label: "Contact", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
      style: "stack",
      boxKey: "Contact",
      sub: [
        { name: "phone", label: "Phone", flags: MdCol.TEXT | MdCol.REQUIRED },
        { name: "email", label: "Email", flags: MdCol.TEXT },
      ],
    },
    {
      name: "org_unit_id",
      label: "Branch", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        optionsSql:
          "SELECT id, ou_name FROM org_units WHERE deleted_at IS NULL ORDER BY ou_name ASC;",
        table: "org_units",
        labelCol: "ou_name",
      },
    },
    {
      name: "village_id",
      label: "Village", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.FK_CASCADE,
      fk: {
        optionsSql:
          "SELECT id, name_kh FROM villages WHERE deleted_at IS NULL ORDER BY name_kh ASC;",
        table: "villages",
        labelCol: "name_kh",
      },
    },
    {
      name: "activity",
      label: "Activity", flags: MdCol.COMPOSITE | MdCol.DISPLAY | MdCol.COMPUTED,
      style: "activity",
      boxKey: "Activity",
      sub: [
        { name: "created_at", label: "Joined", flags: MdCol.DATE },
        { name: "updated_at", label: "Edited", flags: MdCol.DATE },
        { name: "deleted_at", label: "Deleted", flags: MdCol.DATE },
      ],
    },
  ],
  children: [
    {
      table: "user_roles",
      title: "Roles",
      fkColumn: "user_id",
      fkLabel: "User",
      fkCondition: null,
      crudPath: "/pos/user_roles",
      softDelete: true,
      codeField: null,
      columns: [
        {
          name: "role_id",
          label: "Roles", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
          fk: {
            optionsSql:
              "SELECT id, role_name FROM roles WHERE deleted_at IS NULL ORDER BY role_name ASC;",
            table: "roles",
            labelCol: "role_name",
          },
        },
        { name: "created_at", label: "Linked", flags: MdCol.DATE | MdCol.DISPLAY | MdCol.COMPUTED },
      ],
      fkOptionsSql:
        "SELECT id, username FROM users WHERE id = ? ORDER BY username ASC;",
      fkTable: "users",
      fkLabelCol: "username",
    },
    {
      table: "customer_interactions",
      title: "Activity",
      fkColumn: "user_id",
      fkLabel: "User",
      fkCondition: null,
      crudPath: "/pos/customer_interactions",
      softDelete: true,
      codeField: null,
      columns: [
        {
          name: "customer_id",
          label: "Customer", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
          fk: {
            optionsSql:
              "SELECT id, id AS label FROM customers WHERE deleted_at IS NULL ORDER BY id ASC;",
            table: "customers",
            labelCol: "id",
          },
        },
        {
          name: "event",
          label: "Event", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
          style: "stack",
          boxKey: "Event",
          sub: [
            {
              name: "kind",
              label: "Kind",
              flags: MdCol.FK_SELECT | MdCol.REQUIRED,
              fk: {
                optionsSql:
                  "SELECT id, label FROM interaction_kind_dicts ORDER BY sort_order, id;",
                table: "interaction_kind_dicts",
                labelCol: "label",
              },
            },
            { name: "raw_payload", label: "Payload", flags: MdCol.TEXT | MdCol.REQUIRED },
          ],
        },
        // Same 0015 blame columns as the customer-scoped Activity tab.
        { name: "visitor_id", label: "Visitor", flags: MdCol.TEXT | MdCol.DISPLAY },
        { name: "source", label: "Source", flags: MdCol.TEXT | MdCol.DISPLAY },
        { name: "flags", label: "Flags", flags: MdCol.NUM | MdCol.DISPLAY },
      ],
      fkOptionsSql:
        "SELECT id, username FROM users WHERE id = ? ORDER BY username ASC;",
      fkTable: "users",
      fkLabelCol: "username",
    },
  ],
  write: {
    singular: "user",
    fallback: "/pos_users",
    required: ["phone", "first_name", "last_name", "username", "email"],
    optional: [
      "profile_pic",
      "status",
      "customer_id",
      "org_unit_id",
      "village_id",
      "user_type_dict_id",
      "gender",
    ],
    cols: [
      "phone",
      "first_name",
      "last_name",
      "username",
      "email",
      "profile_pic",
      "status",
      "customer_id",
      "org_unit_id",
      "village_id",
      "user_type_dict_id",
      "gender",
    ],
    numKeys: [],
    insertSql:
      "INSERT INTO users " +
      "(phone, first_name, last_name, username, email, profile_pic, status, " +
      "customer_id, org_unit_id, village_id, user_type_dict_id, gender) " +
      "VALUES (?, ?, ?, ?, NULLIF(?, ''), NULLIF(?, ''), " +
      "COALESCE(NULLIF(?, ''), 1), NULLIF(?, ''), NULLIF(?, ''), " +
      "NULLIF(?, ''), COALESCE(NULLIF(?, ''), 'CUSTOMER'), " +
      "COALESCE(NULLIF(?, ''), 1));",
    updateSql:
      "UPDATE users SET phone = COALESCE(NULLIF(?, ''), phone), " +
      "first_name = ?, last_name = ?, username = ?, " +
      "email = NULLIF(?, ''), " +
      "profile_pic = COALESCE(NULLIF(?, ''), profile_pic), " +
      "status = COALESCE(NULLIF(?, ''), status), " +
      "customer_id = COALESCE(NULLIF(?, ''), customer_id), " +
      "org_unit_id = COALESCE(NULLIF(?, ''), org_unit_id), " +
      "village_id = COALESCE(NULLIF(?, ''), village_id), " +
      "user_type_dict_id = COALESCE(NULLIF(?, ''), user_type_dict_id), " +
      "gender = COALESCE(NULLIF(?, ''), gender) " +
      "WHERE id = ?;",
    softDelete: true,
  },
};

// user_roles.c create_user_role/update_user_role: the child view carries
// user_id in the body (query fallback), role_id in the body.
export const MD_USER_ROLES: MdConfig = {
  table: "user_roles",
  title: "Roles",
  path: "/pos/user_roles",
  crudPath: "/pos/user_roles",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    {
      name: "role_id",
      label: "Roles", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, role_name FROM roles WHERE deleted_at IS NULL ORDER BY role_name ASC;",
        table: "roles",
        labelCol: "role_name",
      },
    },
  ],
  children: [],
  write: {
    singular: "user role",
    fallback: "/pos_users",
    required: ["role_id"],
    optional: ["user_id"],
    cols: ["user_id", "role_id"],
    numKeys: [],
    updateCols: ["role_id"],
    softDelete: true,
  },
};

// customer_interactions.c: user_id/customer_id ride the optional block
// (body first, query second), the payload keys are required.
export const MD_CUSTOMER_INTERACTIONS: MdConfig = {
  table: "customer_interactions",
  title: "Activity",
  path: "/pos/customer_interactions",
  crudPath: "/pos/customer_interactions",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    {
      name: "kind",
      label: "Kind",
      flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, label FROM interaction_kind_dicts ORDER BY sort_order, id;",
        table: "interaction_kind_dicts",
        labelCol: "label",
      },
    },
    { name: "raw_payload", label: "Payload", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
  ],
  children: [],
  write: {
    singular: "interaction",
    fallback: "/pos_users",
    required: ["kind", "raw_payload"],
    optional: ["user_id", "customer_id"],
    cols: ["user_id", "customer_id", "kind", "raw_payload"],
    numKeys: [],
    updateCols: ["kind", "raw_payload", "user_id"],
    softDelete: true,
  },
};
