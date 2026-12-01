import { MD_ORG } from "@/app/lib/md/org";
import {
  mdGet404,
  mdUpdateHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/org/:id/update — webc SERVE_UPDATE(pos_org, org_unit, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_ORG));
export const GET = mdGet404;
