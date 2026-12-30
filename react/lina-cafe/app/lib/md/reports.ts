import type { MdConfig } from "@/app/lib/master-child";

export const MD_REPORTS: MdConfig = {
  table: "reports",
  title: "Reports",
  path: "/pos/reports",
  crudPath: "/pos/reports",
  readOnly: true,
  createOnly: false,
  fields: [],
  children: [],
  softDelete: false,
  write: {
    singular: "report",
    fallback: "/pos_reports",
    required: [],
    optional: [],
    cols: [],
    numKeys: [],
    insertNull: [],
    updateCols: [],
    updateSql: "",
    softDelete: false,
  },
};
