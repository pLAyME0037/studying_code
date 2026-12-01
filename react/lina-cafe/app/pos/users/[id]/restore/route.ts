import {
  MD_USERS,
  mdGet404,
  mdRestoreHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/users/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_users, pos_user).
export const POST = mdRestoreHandler(mdWriteTarget(MD_USERS));
export const GET = mdGet404;
