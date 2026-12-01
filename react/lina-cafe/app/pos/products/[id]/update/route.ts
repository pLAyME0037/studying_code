import { MD_PRODUCTS } from "@/app/lib/md/products";
import {
  mdUpdateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/products/:id/update — webc serve_pos_products_update.
export const POST = mdUpdateHandler(mdWriteTarget(MD_PRODUCTS));
export const GET = mdGet404;
