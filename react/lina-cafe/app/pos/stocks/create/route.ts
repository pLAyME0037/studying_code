import { MD_STOCKS } from "@/app/lib/md/stocks";
import {
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/stocks/create — webc serve_pos_stocks_create.
export const POST = mdCreateHandler(mdWriteTarget(MD_STOCKS));
export const GET = mdGet404;
