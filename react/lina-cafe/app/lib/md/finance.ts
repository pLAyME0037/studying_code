import type { MdConfig } from "@/app/lib/master-child";

// src/pos/finance.c md_finance_columns + serve_pos_finance: financial_ledgers
// is a read_only view (soft_delete 1) and route.c registers GET only, so no
// create form and no edit/delete/restore buttons render. Account and Amounts
// are MD_STACK composite cells; the org FK uses users-style live options.
export const MD_FINANCE: MdConfig = {
  table: "financial_ledgers",
  title: "Finance",
  path: "/pos/finance",
  crudPath: "/pos/finance",
  softDelete: true,
  readOnly: true,
  createOnly: false,
  fields: [
    // MD_FK("org_unit_id", "Org", "org_units", "ou_name", .nullable = false)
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
    // reference_type: ORDER_PAYMENT | EXPENSE | CASH_IN | CASH_OUT (plain
    // COL_TYPE_TEXT in webc — the comment lists values, not an MD_CHOICE).
    { name: "reference_type", label: "Type", display: true, required: true },
    // MD_STACK("Account", MD_FIELD("account_code", ...), MD_FIELD("entry_type", ...))
    {
      name: "account",
      label: "Account",
      display: true,
      style: "stack",
      boxKey: "Account",
      sub: [
        { name: "account_code", label: "Account", required: true },
        { name: "entry_type", label: "Entry", required: true },
      ],
    },
    // MD_STACK("Amounts", amount NUM, balance NUM)
    {
      name: "amounts",
      label: "Amounts",
      display: true,
      style: "stack",
      boxKey: "Amounts",
      sub: [
        { name: "amount", label: "Amount", num: true, required: true },
        { name: "balance", label: "Balance", num: true, required: true },
      ],
    },
    { name: "description", label: "Description", display: true },
  ],
  children: [],
  write: null,
};
