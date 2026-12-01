import { MD_ORDERS } from "@/app/lib/md/orders";
import {
  mdGet404,
  mdUpdateHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/orders/:id/update — webc SERVE_UPDATE(pos_orders, order, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_ORDERS));
export const GET = mdGet404;
