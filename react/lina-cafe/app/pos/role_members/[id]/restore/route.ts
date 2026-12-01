import { MD_ROLE_MEMBERS } from "@/app/lib/md/roles";
import { mdGet404, mdRestoreHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/role_members/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_role_members, user_role).
export const POST = mdRestoreHandler(mdWriteTarget(MD_ROLE_MEMBERS));
export const GET = mdGet404;
