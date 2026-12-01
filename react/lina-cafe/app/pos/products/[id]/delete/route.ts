import { MD_PRODUCTS } from "@/app/lib/md/products";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/products/:id/delete — webc serve_pos_products_soft_delete.
export const POST = mdDeleteHandler(mdWriteTarget(MD_PRODUCTS));
export const GET = mdGet404;
