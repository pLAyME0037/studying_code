import { MD_CUSTOMERS } from "@/app/lib/md/customers";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/customers/create — webc SERVE_CREATE(pos_customers, customer, …).
export const POST = mdCreateHandler(mdWriteTarget(MD_CUSTOMERS));
export const GET = mdGet404;
