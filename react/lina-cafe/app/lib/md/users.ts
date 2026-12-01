import type { MdChoice, MdConfig } from "@/app/lib/master-child";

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
      label: "User",
      display: true,
      style: "avatar",
      boxKey: "User",
      sub: [
        { name: "profile_pic", label: "Photo", img: true },
        { name: "first_name", label: "First Name", required: true },
        { name: "last_name", label: "Last Name", required: true },
        { name: "username", label: "Username", required: true },
        {
          name: "status",
          label: "Status",
          choices: STATUS_CHOICES,
          sql: "CASE status WHEN 1 THEN 'ACTIVE' WHEN 0 THEN 'INACTIVE' ELSE 'SUSPENDED' END",
        },
      ],
    },
    {
      name: "type_gender",
      label: "Type & Gender",
      display: true,
      style: "stack",
      boxKey: "Type & Gender",
      sub: [
        {
          name: "gender",
          label: "Gender",
          choices: GENDER_CHOICES,
          sql: "CASE gender WHEN 1 THEN 'MALE' WHEN 0 THEN 'FEMALE' ELSE 'NON' END",
        },
        {
          name: "user_type_dict_id",
          label: "Type",
          required: true,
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
      label: "Contact",
      display: true,
      style: "stack",
      boxKey: "Contact",
      sub: [
        { name: "phone", label: "Phone", required: true },
        { name: "email", label: "Email" },
      ],
    },
    {
      name: "org_unit_id",
      label: "Branch",
      display: true,
      fk: {
        optionsSql:
          "SELECT id, ou_name FROM org_units WHERE deleted_at IS NULL ORDER BY ou_name ASC;",
        table: "org_units",
        labelCol: "ou_name",
      },
    },
    {
      name: "village_id",
      label: "Village",
      display: true,
      fk: {
        optionsSql:
          "SELECT id, name_kh FROM villages WHERE deleted_at IS NULL ORDER BY name_kh ASC;",
        table: "villages",
        labelCol: "name_kh",
        cascade: true,
      },
    },
    {
      name: "activity",
      label: "Activity",
      display: true,
      style: "activity",
      computed: true,
      boxKey: "Activity",
      sub: [
        { name: "created_at", label: "Joined", date: true },
        { name: "updated_at", label: "Edited", date: true },
        { name: "deleted_at", label: "Deleted", date: true },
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
          label: "Roles",
          display: true,
          required: true,
          fk: {
            optionsSql:
              "SELECT id, role_name FROM roles WHERE deleted_at IS NULL ORDER BY role_name ASC;",
            table: "roles",
            labelCol: "role_name",
          },
        },
        { name: "created_at", label: "Linked", display: true, date: true, computed: true },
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
          label: "Customer",
          display: true,
          fk: {
            optionsSql:
              "SELECT id, id AS label FROM customers WHERE deleted_at IS NULL ORDER BY id ASC;",
            table: "customers",
            labelCol: "id",
          },
        },
        {
          name: "event",
          label: "Event",
          display: true,
          style: "stack",
          boxKey: "Event",
          sub: [
            { name: "interaction_type", label: "Kind", required: true },
            { name: "raw_payload", label: "Payload", required: true },
          ],
        },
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
      label: "Roles",
      display: true,
      required: true,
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
    { name: "interaction_type", label: "Kind", display: true, required: true },
    { name: "raw_payload", label: "Payload", display: true, required: true },
  ],
  children: [],
  write: {
    singular: "interaction",
    fallback: "/pos_users",
    required: ["interaction_type", "raw_payload"],
    optional: ["user_id", "customer_id"],
    cols: ["user_id", "customer_id", "interaction_type", "raw_payload"],
    numKeys: [],
    updateCols: ["interaction_type", "raw_payload", "user_id"],
    softDelete: true,
  },
};
