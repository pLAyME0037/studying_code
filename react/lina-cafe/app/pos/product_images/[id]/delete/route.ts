import { MD_PRODUCT_IMAGES } from "@/app/lib/md/product-images";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/product_images/:id/delete — webc serve_pos_product_images_soft_delete.
export const POST = mdDeleteHandler(mdWriteTarget(MD_PRODUCT_IMAGES));
export const GET = mdGet404;
