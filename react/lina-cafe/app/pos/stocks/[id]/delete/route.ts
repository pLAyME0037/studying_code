import { MD_STOCKS } from "@/app/lib/md/stocks";
import {
  mdDeleteHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/stocks/:id/delete — webc serve_pos_stocks_soft_delete.
export const POST = mdDeleteHandler(mdWriteTarget(MD_STOCKS));
export const GET = mdGet404;
