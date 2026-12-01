import {
  MD_USERS,
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/users/create — webc SERVE_CREATE(pos_users, pos_user, …).
export const POST = mdCreateHandler(mdWriteTarget(MD_USERS));
export const GET = mdGet404;
