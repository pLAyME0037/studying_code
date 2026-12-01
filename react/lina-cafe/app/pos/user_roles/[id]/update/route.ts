import {
  MD_USER_ROLES,
  mdGet404,
  mdUpdateHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/user_roles/:id/update — webc SERVE_UPDATE(pos_user_roles, user_role, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_USER_ROLES));
export const GET = mdGet404;
