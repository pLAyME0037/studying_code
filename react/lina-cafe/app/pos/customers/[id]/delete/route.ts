import { MD_CUSTOMERS } from "@/app/lib/md/customers";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/customers/:id/delete — webc SERVE_SOFT_DELETE(pos_customers, customer).
export const POST = mdDeleteHandler(mdWriteTarget(MD_CUSTOMERS));
export const GET = mdGet404;
