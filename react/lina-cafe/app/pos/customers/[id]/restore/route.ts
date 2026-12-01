import { MD_CUSTOMERS } from "@/app/lib/md/customers";
import {
  mdGet404,
  mdRestoreHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/customers/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_customers, customer).
export const POST = mdRestoreHandler(mdWriteTarget(MD_CUSTOMERS));
export const GET = mdGet404;
