import { MD_STAFF } from "@/app/lib/md/staff";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/staff/create — webc SERVE_CREATE(pos_staff, staff_member, …).
export const POST = mdCreateHandler(mdWriteTarget(MD_STAFF));
export const GET = mdGet404;
