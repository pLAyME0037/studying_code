import { MD_ORG } from "@/app/lib/md/org";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/org/create — webc SERVE_CREATE(pos_org, org_unit, …).
export const POST = mdCreateHandler(mdWriteTarget(MD_ORG));
export const GET = mdGet404;
