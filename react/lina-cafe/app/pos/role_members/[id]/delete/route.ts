import { MD_ROLE_MEMBERS } from "@/app/lib/md/roles";
import { mdDeleteHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/role_members/:id/delete — webc SERVE_SOFT_DELETE(pos_role_members, user_role).
export const POST = mdDeleteHandler(mdWriteTarget(MD_ROLE_MEMBERS));
export const GET = mdGet404;
