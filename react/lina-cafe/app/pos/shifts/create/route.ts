import { MD_SHIFTS } from "@/app/lib/md/shifts";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/shifts/create — webc SERVE_CREATE(pos_shifts, cash_shift, …).
export const POST = mdCreateHandler(mdWriteTarget(MD_SHIFTS));
export const GET = mdGet404;
