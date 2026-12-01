import { MD_ROLE_PERMISSIONS } from "@/app/lib/md/roles";
import { mdCreateHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/role_permissions/create — webc SERVE_CREATE(pos_role_permissions, role_permission, …). The child tab has no standalone GET page.
export const POST = mdCreateHandler(mdWriteTarget(MD_ROLE_PERMISSIONS));
export const GET = mdGet404;
