import { MD_SHIFTS } from "@/app/lib/md/shifts";
import {
  mdGet404,
  mdUpdateHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/shifts/:id/update — webc SERVE_UPDATE(pos_shifts, cash_shift, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_SHIFTS));
export const GET = mdGet404;
