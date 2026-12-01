import { MD_SHIFTS } from "@/app/lib/md/shifts";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/shifts/:id/delete — webc SERVE_SOFT_DELETE(pos_shifts, cash_shift).
export const POST = mdDeleteHandler(mdWriteTarget(MD_SHIFTS));
export const GET = mdGet404;
