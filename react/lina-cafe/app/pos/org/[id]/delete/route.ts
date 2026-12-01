import { MD_ORG } from "@/app/lib/md/org";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/org/:id/delete — webc SERVE_SOFT_DELETE(pos_org, org_unit).
export const POST = mdDeleteHandler(mdWriteTarget(MD_ORG));
export const GET = mdGet404;
