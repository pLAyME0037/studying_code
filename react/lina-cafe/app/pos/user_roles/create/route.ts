import {
  MD_USER_ROLES,
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/user_roles/create — webc SERVE_CREATE(pos_user_roles, …); the child
// tab has no standalone GET page.
export const POST = mdCreateHandler(mdWriteTarget(MD_USER_ROLES));
export const GET = mdGet404;
