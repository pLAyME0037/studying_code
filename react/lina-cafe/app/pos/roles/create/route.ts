import { MD_ROLES } from "@/app/lib/md/roles";
import { mdCreateHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/roles/create — webc SERVE_CREATE(pos_roles, role, …).
export const POST = mdCreateHandler(mdWriteTarget(MD_ROLES));
export const GET = mdGet404;
