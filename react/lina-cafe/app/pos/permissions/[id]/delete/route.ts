import { MD_PERMISSIONS } from "@/app/lib/md/permissions";
import { mdDeleteHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/permissions/:id/delete — webc SERVE_SOFT_DELETE(pos_permissions, permission).
export const POST = mdDeleteHandler(mdWriteTarget(MD_PERMISSIONS));
export const GET = mdGet404;
