import {
  MD_USERS,
  mdGet404,
  mdDeleteHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/users/:id/delete — webc SERVE_SOFT_DELETE(pos_users, pos_user).
export const POST = mdDeleteHandler(mdWriteTarget(MD_USERS));
export const GET = mdGet404;
