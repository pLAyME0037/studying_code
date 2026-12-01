import { MD_DELIVERIES } from "@/app/lib/md/deliveries";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/deliveries/create — webc
// SERVE_CREATE(pos_deliveries, delivery, …); the child tab has no
// standalone GET page.
export const POST = mdCreateHandler(mdWriteTarget(MD_DELIVERIES));
export const GET = mdGet404;
