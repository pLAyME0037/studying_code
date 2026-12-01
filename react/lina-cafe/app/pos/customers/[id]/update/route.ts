import { MD_CUSTOMERS } from "@/app/lib/md/customers";
import {
  mdGet404,
  mdUpdateHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/customers/:id/update — webc SERVE_UPDATE(pos_customers, customer, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_CUSTOMERS));
export const GET = mdGet404;
