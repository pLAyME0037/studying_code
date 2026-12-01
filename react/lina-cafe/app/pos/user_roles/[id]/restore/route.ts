import {
  MD_USER_ROLES,
  mdGet404,
  mdRestoreHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/user_roles/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_user_roles, user_role).
export const POST = mdRestoreHandler(mdWriteTarget(MD_USER_ROLES));
export const GET = mdGet404;
