import { MD_VARIANTS } from "@/app/lib/md/variants";
import {
  mdUpdateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/variants/:id/update — webc serve_pos_variants_update.
export const POST = mdUpdateHandler(mdWriteTarget(MD_VARIANTS));
export const GET = mdGet404;
