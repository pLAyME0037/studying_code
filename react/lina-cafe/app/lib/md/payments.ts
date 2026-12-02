import type { MdConfig } from "@/app/lib/master-child";
import { MdCol } from "@/app/lib/md-flags";

// src/pos/payments.c create_payment/update_payment + the
// md_pos_payment_columns shape declared in src/pos/orders.c.
// Child-only module: the Payments tab of /pos/orders owns every row, so
// webc registers write routes only (no standalone GET page).
export const MD_PAYMENTS: MdConfig = {
  table: "payments",
  title: "Payments",
  path: "/pos/payments",
  crudPath: "/pos/payments",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  // md_pos_payment_columns
  fields: [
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
  children: [],
  // SERVE_CREATE/SERVE_UPDATE(pos_payments, payment, pay_fields,
  // pay_opt_fields) + SERVE_SOFT_DELETE(pos_payments, payment).
  write: {
    singular: "payment",
    fallback: "/pos_payments",
    required: ["amount", "payment_status", "transaction_ref"],
    optional: ["payment_method_dict_id", "raw_payload", "order_id"],
    // create_payment's bind order = the INSERT column list.
    cols: [
      "order_id",
      "payment_method_dict_id",
      "amount",
      "payment_status",
      "transaction_ref",
      "raw_payload",
    ],
    numKeys: ["amount"],
    // sql_fgsv binds: "" -> NULL.
    insertNull: [
      "order_id",
      "payment_method_dict_id",
      "transaction_ref",
      "raw_payload",
    ],
    // create_payment: an empty status stores "COMPLETED" on insert only
    // (update_payment keeps the stored value).
    defaults: { payment_status: "COMPLETED" },
    // update_payment never rewrites raw_payload.
    updateCols: [
      "payment_method_dict_id",
      "amount",
      "payment_status",
      "transaction_ref",
    ],
    softDelete: true,
  },
};
