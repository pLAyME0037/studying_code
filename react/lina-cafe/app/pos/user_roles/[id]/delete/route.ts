import {
  MD_USER_ROLES,
  mdGet404,
  mdDeleteHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/user_roles/:id/delete — webc SERVE_SOFT_DELETE(pos_user_roles, user_role).
export const POST = mdDeleteHandler(mdWriteTarget(MD_USER_ROLES));
export const GET = mdGet404;
