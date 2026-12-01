import { MD_STOCKS } from "@/app/lib/md/stocks";
import {
  mdRestoreHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/stocks/:id/restore — webc serve_pos_stocks_restore.
export const POST = mdRestoreHandler(mdWriteTarget(MD_STOCKS));
export const GET = mdGet404;
