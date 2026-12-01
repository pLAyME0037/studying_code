import { MD_PERMISSIONS } from "@/app/lib/md/permissions";
import { mdGet404, mdRestoreHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/permissions/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_permissions, permission).
export const POST = mdRestoreHandler(mdWriteTarget(MD_PERMISSIONS));
export const GET = mdGet404;
