import { MD_ROLE_MEMBERS } from "@/app/lib/md/roles";
import { mdGet404, mdUpdateHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/role_members/:id/update — webc SERVE_UPDATE(pos_role_members, role_member, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_ROLE_MEMBERS));
export const GET = mdGet404;
