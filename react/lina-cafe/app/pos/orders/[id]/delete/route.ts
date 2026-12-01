import { MD_ORDERS } from "@/app/lib/md/orders";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/orders/:id/delete — webc SERVE_SOFT_DELETE(pos_orders, order).
export const POST = mdDeleteHandler(mdWriteTarget(MD_ORDERS));
export const GET = mdGet404;
