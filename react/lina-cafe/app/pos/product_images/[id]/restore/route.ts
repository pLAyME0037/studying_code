import { MD_PRODUCT_IMAGES } from "@/app/lib/md/product-images";
import {
  mdRestoreHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/product_images/:id/restore — webc serve_pos_product_images_restore.
export const POST = mdRestoreHandler(mdWriteTarget(MD_PRODUCT_IMAGES));
export const GET = mdGet404;
