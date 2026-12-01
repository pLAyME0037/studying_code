import { MD_ROLE_PERMISSIONS } from "@/app/lib/md/roles";
import { mdGet404, mdRestoreHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/role_permissions/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_role_permissions, role_permission).
export const POST = mdRestoreHandler(mdWriteTarget(MD_ROLE_PERMISSIONS));
export const GET = mdGet404;
