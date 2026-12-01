import { MD_ROLE_PERMISSIONS } from "@/app/lib/md/roles";
import { mdGet404, mdUpdateHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/role_permissions/:id/update — webc SERVE_UPDATE(pos_role_permissions, role_permission, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_ROLE_PERMISSIONS));
export const GET = mdGet404;
