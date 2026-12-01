import { MD_ORDER_ITEMS } from "@/app/lib/md/order-items";
import {
  mdGet404,
  mdUpdateHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/order_items/:id/update — webc
// SERVE_UPDATE(pos_order_items, order_item, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_ORDER_ITEMS));
export const GET = mdGet404;
