import { MD_DELIVERIES } from "@/app/lib/md/deliveries";
import {
  mdGet404,
  mdRestoreHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/deliveries/:id/restore — webc the restore half of
// SERVE_SOFT_DELETE(pos_deliveries, delivery).
export const POST = mdRestoreHandler(mdWriteTarget(MD_DELIVERIES));
export const GET = mdGet404;
