import { MD_ROLES } from "@/app/lib/md/roles";
import { mdGet404, mdUpdateHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/roles/:id/update — webc SERVE_UPDATE(pos_roles, role, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_ROLES));
export const GET = mdGet404;
