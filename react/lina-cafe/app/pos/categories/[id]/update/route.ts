import { MD_CATEGORIES } from "@/app/lib/md/categories";
import {
  mdUpdateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/categories/:id/update — webc serve_pos_categories_update.
export const POST = mdUpdateHandler(mdWriteTarget(MD_CATEGORIES));
export const GET = mdGet404;
