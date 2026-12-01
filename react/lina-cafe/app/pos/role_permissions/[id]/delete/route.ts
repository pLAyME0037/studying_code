import { MD_ROLE_PERMISSIONS } from "@/app/lib/md/roles";
import { mdDeleteHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/role_permissions/:id/delete — webc SERVE_SOFT_DELETE(pos_role_permissions, role_permission).
export const POST = mdDeleteHandler(mdWriteTarget(MD_ROLE_PERMISSIONS));
export const GET = mdGet404;
