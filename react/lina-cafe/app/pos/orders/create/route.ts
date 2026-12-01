import { MD_ORDERS } from "@/app/lib/md/orders";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/orders/create — webc SERVE_CREATE(pos_orders, order, …).
export const POST = mdCreateHandler(mdWriteTarget(MD_ORDERS));
export const GET = mdGet404;
