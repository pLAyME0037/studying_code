import { MD_PRODUCT_IMAGES } from "@/app/lib/md/product-images";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/product_images/create — webc serve_pos_product_images_create.
export const POST = mdCreateHandler(mdWriteTarget(MD_PRODUCT_IMAGES));
export const GET = mdGet404;
