import { MD_ROLE_MEMBERS } from "@/app/lib/md/roles";
import { mdCreateHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/role_members/create — webc SERVE_CREATE(pos_role_members, role_member, …). The child tab has no standalone GET page.
export const POST = mdCreateHandler(mdWriteTarget(MD_ROLE_MEMBERS));
export const GET = mdGet404;
