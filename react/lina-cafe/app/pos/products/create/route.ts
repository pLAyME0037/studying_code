import { MD_PRODUCTS } from "@/app/lib/md/products";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/products/create — webc serve_pos_products_create.
export const POST = mdCreateHandler(mdWriteTarget(MD_PRODUCTS));
export const GET = mdGet404;
