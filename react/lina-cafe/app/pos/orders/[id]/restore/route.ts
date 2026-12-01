import { MD_ORDERS } from "@/app/lib/md/orders";
import {
  mdGet404,
  mdRestoreHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/orders/:id/restore — webc the restore half of
// SERVE_SOFT_DELETE(pos_orders, order).
export const POST = mdRestoreHandler(mdWriteTarget(MD_ORDERS));
export const GET = mdGet404;
