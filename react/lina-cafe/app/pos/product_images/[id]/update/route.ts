import { MD_PRODUCT_IMAGES } from "@/app/lib/md/product-images";
import {
  mdUpdateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/product_images/:id/update — webc serve_pos_product_images_update.
export const POST = mdUpdateHandler(mdWriteTarget(MD_PRODUCT_IMAGES));
export const GET = mdGet404;
