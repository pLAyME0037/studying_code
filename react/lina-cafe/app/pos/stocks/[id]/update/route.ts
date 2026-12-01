import { MD_STOCKS } from "@/app/lib/md/stocks";
import {
  mdUpdateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/stocks/:id/update — webc serve_pos_stocks_update.
export const POST = mdUpdateHandler(mdWriteTarget(MD_STOCKS));
export const GET = mdGet404;
