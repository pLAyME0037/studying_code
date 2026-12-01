import { MD_ORG } from "@/app/lib/md/org";
import {
  mdGet404,
  mdRestoreHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/org/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_org, org_unit).
export const POST = mdRestoreHandler(mdWriteTarget(MD_ORG));
export const GET = mdGet404;
