import { MD_ORDER_ITEMS } from "@/app/lib/md/order-items";
import {
  mdGet404,
  mdRestoreHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/order_items/:id/restore — webc the restore half of
// SERVE_SOFT_DELETE(pos_order_items, order_item).
export const POST = mdRestoreHandler(mdWriteTarget(MD_ORDER_ITEMS));
export const GET = mdGet404;
