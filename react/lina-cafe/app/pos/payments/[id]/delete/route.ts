import { MD_PAYMENTS } from "@/app/lib/md/payments";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/payments/:id/delete — webc
// SERVE_SOFT_DELETE(pos_payments, payment).
export const POST = mdDeleteHandler(mdWriteTarget(MD_PAYMENTS));
export const GET = mdGet404;
