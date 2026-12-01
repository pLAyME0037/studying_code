import { MD_VARIANTS } from "@/app/lib/md/variants";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/variants/:id/delete — webc serve_pos_variants_soft_delete.
export const POST = mdDeleteHandler(mdWriteTarget(MD_VARIANTS));
export const GET = mdGet404;
