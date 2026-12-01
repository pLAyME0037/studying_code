import { MD_SHIFTS } from "@/app/lib/md/shifts";
import {
  mdGet404,
  mdRestoreHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/shifts/:id/restore — webc the restore half of
// SERVE_SOFT_DELETE(pos_shifts, cash_shift).
export const POST = mdRestoreHandler(mdWriteTarget(MD_SHIFTS));
export const GET = mdGet404;
