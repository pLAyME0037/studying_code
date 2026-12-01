import { MD_CATEGORIES } from "@/app/lib/md/categories";
import {
  mdRestoreHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/categories/:id/restore — webc serve_pos_categories_restore.
export const POST = mdRestoreHandler(mdWriteTarget(MD_CATEGORIES));
export const GET = mdGet404;
