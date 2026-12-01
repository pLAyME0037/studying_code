import { MD_STAFF } from "@/app/lib/md/staff";
import {
  mdGet404,
  mdRestoreHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/staff/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_staff, staff_member).
export const POST = mdRestoreHandler(mdWriteTarget(MD_STAFF));
export const GET = mdGet404;
