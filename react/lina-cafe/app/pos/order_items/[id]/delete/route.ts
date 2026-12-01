import { MD_ORDER_ITEMS } from "@/app/lib/md/order-items";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/order_items/:id/delete — webc
// SERVE_SOFT_DELETE(pos_order_items, order_item).
export const POST = mdDeleteHandler(mdWriteTarget(MD_ORDER_ITEMS));
export const GET = mdGet404;
