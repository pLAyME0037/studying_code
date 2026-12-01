import { MD_VARIANTS } from "@/app/lib/md/variants";
import {
  mdRestoreHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/variants/:id/restore — webc serve_pos_variants_restore.
export const POST = mdRestoreHandler(mdWriteTarget(MD_VARIANTS));
export const GET = mdGet404;
