import { MD_ROLES } from "@/app/lib/md/roles";
import { mdDeleteHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/roles/:id/delete — webc SERVE_SOFT_DELETE(pos_roles, role).
export const POST = mdDeleteHandler(mdWriteTarget(MD_ROLES));
export const GET = mdGet404;
