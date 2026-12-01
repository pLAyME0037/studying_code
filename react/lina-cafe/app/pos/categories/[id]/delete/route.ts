import { MD_CATEGORIES } from "@/app/lib/md/categories";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/categories/:id/delete — webc serve_pos_categories_soft_delete.
export const POST = mdDeleteHandler(mdWriteTarget(MD_CATEGORIES));
export const GET = mdGet404;
