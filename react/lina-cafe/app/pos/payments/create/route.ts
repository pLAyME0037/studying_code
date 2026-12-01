import { MD_PAYMENTS } from "@/app/lib/md/payments";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/payments/create — webc SERVE_CREATE(pos_payments, payment, …);
// the child tab has no standalone GET page.
export const POST = mdCreateHandler(mdWriteTarget(MD_PAYMENTS));
export const GET = mdGet404;
