import { MD_DELIVERIES } from "@/app/lib/md/deliveries";
import {
  mdGet404,
  mdUpdateHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/deliveries/:id/update — webc
// SERVE_UPDATE(pos_deliveries, delivery, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_DELIVERIES));
export const GET = mdGet404;
