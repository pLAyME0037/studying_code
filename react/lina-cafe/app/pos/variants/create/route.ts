import { MD_VARIANTS } from "@/app/lib/md/variants";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/variants/create — webc serve_pos_variants_create.
export const POST = mdCreateHandler(mdWriteTarget(MD_VARIANTS));
export const GET = mdGet404;
