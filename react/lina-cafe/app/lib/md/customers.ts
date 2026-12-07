import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";
import { MD_USERS } from "./users";

// src/pos/customers.c md_customers_columns + serve_pos_customers (children
// users + customer_interactions) + create_customer/update_customer/
// soft_delete_customer (route.c registers create/update/delete/restore).
// customers has no name column (0003), so the scoped parent select labels
// the master row by its id, exactly like the users.customer_id FK does.
export const MD_CUSTOMERS: MdConfig = {
  table: "customers",
  title: "Customers",
  path: "/pos/customers",
  crudPath: "/pos/customers",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    // MD_FK("customer_type_dict_id", "Tier", "dictionaries", "label",
    //       .fk_where = "category = 'CUSTOMER_TYPE'", .nullable = false)
    {
      name: "customer_type_dict_id",
      label: "Tier", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, label FROM dictionaries WHERE category = 'CUSTOMER_TYPE' AND deleted_at IS NULL ORDER BY label ASC;",
        table: "dictionaries",
        labelCol: "label",
      },
    },
    // MD_FIELD("loyalty_points", "Points", COL_TYPE_NUM, .nullable = false)
    { name: "loyalty_points", label: "Points", flags: MdCol.NUM | MdCol.DISPLAY | MdCol.REQUIRED },
    // MD_FIELD("created_at", "Since", COL_TYPE_DATE, .nullable = false,
    //          .computed = 1)
    { name: "created_at", label: "Since", flags: MdCol.DATE | MdCol.DISPLAY | MdCol.COMPUTED },
  ],
  children: [
    {
      // customers.c MD_ChildTab on users: columns = md_pos_users_columns
      // (pos.c) verbatim, already ported as MD_USERS.fields.
      table: "users",
      title: "Users",
      fkColumn: "customer_id",
      fkLabel: "Customer",
      fkCondition: null,
      crudPath: "/pos/users",
      softDelete: true,
      codeField: null,
      columns: MD_USERS.fields,
      fkOptionsSql: "SELECT id, id FROM customers WHERE id = ?;",
      fkTable: "customers",
      fkLabelCol: "id",
    },
    {
      // customers.c md_interaction_columns (user_id stays a flat FK so the
      // cell shows the user name, not the raw id) + MD_STACK("Event", ...).
      table: "customer_interactions",
      title: "Activity",
      fkColumn: "customer_id",
      fkLabel: "Customer",
      fkCondition: null,
      crudPath: "/pos/customer_interactions",
      softDelete: true,
      codeField: null,
      columns: [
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
        {
          name: "event",
          label: "Event", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
          style: "stack",
          boxKey: "Event",
          sub: [
            {
              name: "kind",
              label: "Kind", flags: MdCol.FK_SELECT | MdCol.REQUIRED,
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
        // 0015 blame: anonymous storefront rows carry the webc_vid device id
        // and the source that wrote them (STORE/POS/...); flags holds the
        // EDITED/PINNED/SYSTEM/PRIVATE bits (0014).
        { name: "visitor_id", label: "Visitor", flags: MdCol.TEXT | MdCol.DISPLAY },
        { name: "source", label: "Source", flags: MdCol.TEXT | MdCol.DISPLAY },
        { name: "flags", label: "Flags", flags: MdCol.NUM | MdCol.DISPLAY },
      ],
      fkOptionsSql: "SELECT id, id FROM customers WHERE id = ?;",
      fkTable: "customers",
      fkLabelCol: "id",
    },
  ],
  // cst_fields[] = { customer_type_dict_id, loyalty_points };
  // cst_opt_fields[] = {} — create binds points through sql_num ("" -> 0),
  // update COALESCEs both ("" keeps the stored value).
  write: {
    singular: "customer",
    fallback: "/pos_customers",
    required: ["customer_type_dict_id", "loyalty_points"],
    optional: [],
    cols: ["customer_type_dict_id", "loyalty_points"],
    numKeys: ["loyalty_points"],
    softDelete: true,
  },
};
