import { MD_STAFF } from "@/app/lib/md/staff";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/staff/:id/delete — webc SERVE_SOFT_DELETE(pos_staff, staff_member).
export const POST = mdDeleteHandler(mdWriteTarget(MD_STAFF));
export const GET = mdGet404;
