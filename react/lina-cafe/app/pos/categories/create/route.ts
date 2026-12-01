import { MD_CATEGORIES } from "@/app/lib/md/categories";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/categories/create — webc serve_pos_categories_create.
export const POST = mdCreateHandler(mdWriteTarget(MD_CATEGORIES));
export const GET = mdGet404;
