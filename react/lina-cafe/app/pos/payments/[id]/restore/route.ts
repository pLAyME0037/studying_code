import { MD_PAYMENTS } from "@/app/lib/md/payments";
import {
  mdGet404,
  mdRestoreHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/payments/:id/restore — webc the restore half of
// SERVE_SOFT_DELETE(pos_payments, payment).
export const POST = mdRestoreHandler(mdWriteTarget(MD_PAYMENTS));
export const GET = mdGet404;
