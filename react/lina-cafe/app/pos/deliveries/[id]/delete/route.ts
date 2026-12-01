import { MD_DELIVERIES } from "@/app/lib/md/deliveries";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/deliveries/:id/delete — webc
// SERVE_SOFT_DELETE(pos_deliveries, delivery).
export const POST = mdDeleteHandler(mdWriteTarget(MD_DELIVERIES));
export const GET = mdGet404;
