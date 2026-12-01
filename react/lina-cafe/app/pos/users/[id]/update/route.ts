import {
  MD_USERS,
  mdGet404,
  mdUpdateHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/users/:id/update — webc SERVE_UPDATE(pos_users, pos_user, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_USERS));
export const GET = mdGet404;
