import { MD_ORDER_ITEMS } from "@/app/lib/md/order-items";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/order_items/create — webc
// SERVE_CREATE(pos_order_items, order_item, …); the child tab has no
// standalone GET page.
export const POST = mdCreateHandler(mdWriteTarget(MD_ORDER_ITEMS));
export const GET = mdGet404;
