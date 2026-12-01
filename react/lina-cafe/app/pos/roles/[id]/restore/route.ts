import { MD_ROLES } from "@/app/lib/md/roles";
import { mdGet404, mdRestoreHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/roles/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_roles, role).
export const POST = mdRestoreHandler(mdWriteTarget(MD_ROLES));
export const GET = mdGet404;
