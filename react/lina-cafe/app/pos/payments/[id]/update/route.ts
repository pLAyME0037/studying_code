import { MD_PAYMENTS } from "@/app/lib/md/payments";
import {
  mdGet404,
  mdUpdateHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/payments/:id/update — webc SERVE_UPDATE(pos_payments, payment, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_PAYMENTS));
export const GET = mdGet404;
