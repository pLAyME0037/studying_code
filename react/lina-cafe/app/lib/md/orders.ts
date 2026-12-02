import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

// src/pos/orders.c md_orders_columns + serve_pos_orders (the order_items /
// payments / deliveries child tabs) + create_order/update_order.
//
// The write SQL is carried verbatim: create_order feeds ord_fields[]
// through sql_fgsv/sql_num in an order that swaps delivery_fee (fields[10])
// ahead of total_amount (fields[8]), and update_order touches 9 columns
// only — shift_id / delivery_fee / order_metadata are never UPDATEd
// because they are not form columns.
export const MD_ORDERS: MdConfig = {
  table: "orders",
  title: "Orders",
  path: "/pos/orders",
  crudPath: "/pos/orders",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  // orders.c MD_MasterConfig .no_live = 1 + .no_create = 1: rows come from
  // the sale/checkout flow, so the add form and the Live tab stay hidden.
  noLive: true,
  noCreate: true,
  // md_orders_columns, in order: order_number + 4 FKs + the Amounts stack.
  fields: [
    { name: "order_number", label: "Order #", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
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
      label: "Cashier", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, staff_code FROM staff WHERE deleted_at IS NULL ORDER BY staff_code ASC;",
        table: "staff",
        labelCol: "staff_code",
      },
    },
    {
      name: "customer_id",
      label: "Customer", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        optionsSql:
          "SELECT id, id FROM customers WHERE deleted_at IS NULL ORDER BY id ASC;",
        table: "customers",
        labelCol: "id",
      },
    },
    {
      name: "order_status_dict_id",
      label: "Status", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
      fk: {
        // MD_FK(..., .fk_where = "category = 'ORDER_STATUS'")
        optionsSql:
          "SELECT id, label FROM dictionaries WHERE (category = 'ORDER_STATUS') " +
          "AND deleted_at IS NULL ORDER BY label ASC;",
        table: "dictionaries",
        labelCol: "label",
      },
    },
    {
      // MD_STACK("Amounts", …) — webc leaves a composite's name NULL, so
      // the query box keys on the label (md_child_query_row fallback).
      name: "amounts",
      label: "Amounts", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
      style: "stack",
      boxKey: "Amounts",
      sub: [
        { name: "subtotal", label: "Subtotal", flags: MdCol.NUM | MdCol.REQUIRED },
        { name: "discount_amount", label: "Discount", flags: MdCol.NUM | MdCol.REQUIRED },
        { name: "tax_amount", label: "Tax", flags: MdCol.NUM | MdCol.REQUIRED },
        { name: "delivery_fee", label: "Delivery Fee", flags: MdCol.NUM | MdCol.REQUIRED },
        { name: "total_amount", label: "Total", flags: MdCol.NUM | MdCol.REQUIRED },
      ],
    },
  ],
  // serve_pos_orders children[] — order_items / payments / deliveries are
  // direct order_id children (no fk_subquery), each soft-deleted.
  children: [
    {
      table: "order_items",
      title: "Items",
      fkColumn: "order_id",
      fkLabel: "Order",
      fkCondition: null,
      crudPath: "/pos/order_items",
      softDelete: true,
      codeField: null,
      // md_pos_order_item_columns
      columns: [
        {
          name: "product_id",
          label: "Product", flags: MdCol.FK_SELECT | MdCol.DISPLAY | MdCol.REQUIRED,
          fk: {
            optionsSql:
              "SELECT id, name FROM products WHERE deleted_at IS NULL ORDER BY name ASC;",
            table: "products",
            labelCol: "name",
          },
        },
        {
          name: "variant_id",
          label: "Variant", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
          fk: {
            optionsSql:
              "SELECT id, variant_name FROM product_variants WHERE deleted_at IS NULL " +
              "ORDER BY variant_name ASC;",
            table: "product_variants",
            labelCol: "variant_name",
          },
        },
        {
          name: "line",
          label: "Line", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
          style: "stack",
          boxKey: "Line",
          sub: [
            { name: "unit_price", label: "Unit", flags: MdCol.NUM | MdCol.REQUIRED },
            { name: "quantity", label: "Qty", flags: MdCol.NUM | MdCol.REQUIRED },
            { name: "total_line", label: "Total", flags: MdCol.NUM | MdCol.REQUIRED },
          ],
        },
      ],
      fkOptionsSql: "SELECT id, order_number FROM orders WHERE id = ?;",
      fkTable: "orders",
      fkLabelCol: "order_number",
    },
    {
      table: "payments",
      title: "Payments",
      fkColumn: "order_id",
      fkLabel: "Order",
      fkCondition: null,
      crudPath: "/pos/payments",
      softDelete: true,
      codeField: null,
      // md_pos_payment_columns
      columns: [
        {
          name: "payment_method_dict_id",
          label: "Method", flags: MdCol.FK_SELECT | MdCol.DISPLAY,
          fk: {
            // MD_FK(..., .fk_where = "category = 'PAYMENT_METHOD'")
            optionsSql:
              "SELECT id, label FROM dictionaries WHERE (category = 'PAYMENT_METHOD') " +
              "AND deleted_at IS NULL ORDER BY label ASC;",
            table: "dictionaries",
            labelCol: "label",
          },
        },
        {
          name: "payment",
          label: "Payment", flags: MdCol.COMPOSITE | MdCol.DISPLAY,
          style: "stack",
          boxKey: "Payment",
          sub: [
            { name: "amount", label: "Amount", flags: MdCol.NUM | MdCol.REQUIRED },
            { name: "payment_status", label: "Status", flags: MdCol.TEXT | MdCol.REQUIRED },
          ],
        },
        { name: "transaction_ref", label: "Ref", flags: MdCol.TEXT | MdCol.DISPLAY },
      ],
      fkOptionsSql: "SELECT id, order_number FROM orders WHERE id = ?;",
      fkTable: "orders",
      fkLabelCol: "order_number",
    },
    {
      table: "deliveries",
      title: "Delivery",
      fkColumn: "order_id",
      fkLabel: "Order",
      fkCondition: null,
      crudPath: "/pos/deliveries",
      softDelete: true,
      codeField: null,
      // md_pos_delivery_columns
      columns: [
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
      fkOptionsSql: "SELECT id, order_number FROM orders WHERE id = ?;",
      fkTable: "orders",
      fkLabelCol: "order_number",
    },
  ],
  // SERVE_CREATE/SERVE_UPDATE(pos_orders, order, ord_fields, ord_opt_fields)
  // + SERVE_SOFT_DELETE(pos_orders, order).
  write: {
    singular: "order",
    fallback: "/pos_orders",
    required: [
      "order_number",
      "org_unit_id",
      "staff_id",
      "customer_id",
      "order_status_dict_id",
      "subtotal",
      "discount_amount",
      "tax_amount",
      "total_amount",
    ],
    optional: ["shift_id", "delivery_fee", "order_metadata"],
    // CREATE bind order: delivery_fee is bound from fields[10] between
    // tax_amount and total_amount (fields[8]); the column list itself is
    // this same order.
    cols: [
      "order_number",
      "org_unit_id",
      "staff_id",
      "customer_id",
      "order_status_dict_id",
      "subtotal",
      "discount_amount",
      "tax_amount",
      "delivery_fee",
      "total_amount",
      "shift_id",
      "order_metadata",
    ],
    numKeys: [
      "subtotal",
      "discount_amount",
      "tax_amount",
      "delivery_fee",
      "total_amount",
    ],
    // sql_fgsv binds: "" -> NULL.
    insertNull: [
      "customer_id",
      "order_status_dict_id",
      "shift_id",
      "order_metadata",
    ],
    // update_order's SET list: 9 columns, no shift_id/delivery_fee/
    // order_metadata.
    updateCols: [
      "order_number",
      "org_unit_id",
      "staff_id",
      "customer_id",
      "order_status_dict_id",
      "subtotal",
      "discount_amount",
      "tax_amount",
      "total_amount",
    ],
    insertSql:
      "INSERT INTO orders " +
      "(order_number, org_unit_id, staff_id, customer_id, " +
      "order_status_dict_id, subtotal, discount_amount, tax_amount, " +
      "delivery_fee, total_amount, shift_id, order_metadata) " +
      "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);",
    updateSql:
      "UPDATE orders SET " +
      "order_number = COALESCE(NULLIF(?, ''), order_number), " +
      "org_unit_id = COALESCE(NULLIF(?, ''), org_unit_id), " +
      "staff_id = COALESCE(NULLIF(?, ''), staff_id), " +
      "customer_id = COALESCE(NULLIF(?, ''), customer_id), " +
      "order_status_dict_id = COALESCE(NULLIF(?, ''), order_status_dict_id), " +
      "subtotal = COALESCE(NULLIF(?, ''), subtotal), " +
      "discount_amount = COALESCE(NULLIF(?, ''), discount_amount), " +
      "tax_amount = COALESCE(NULLIF(?, ''), tax_amount), " +
      "total_amount = COALESCE(NULLIF(?, ''), total_amount) " +
      "WHERE id = ?;",
    softDelete: true,
  },
};
