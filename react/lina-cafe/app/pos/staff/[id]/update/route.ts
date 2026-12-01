import { MD_STAFF } from "@/app/lib/md/staff";
import {
  mdGet404,
  mdUpdateHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/staff/:id/update — webc SERVE_UPDATE(pos_staff, staff_member, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_STAFF));
export const GET = mdGet404;
