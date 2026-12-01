import { MD_PRODUCTS } from "@/app/lib/md/products";
import {
  mdRestoreHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/products/:id/restore — webc serve_pos_products_restore.
export const POST = mdRestoreHandler(mdWriteTarget(MD_PRODUCTS));
export const GET = mdGet404;
