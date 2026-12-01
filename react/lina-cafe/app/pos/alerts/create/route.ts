import { MD_ALERTS } from "@/app/lib/md/alerts";
import { mdCreateHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/alerts/create — webc SERVE_CREATE(pos_alerts, alert, …).
export const POST = mdCreateHandler(mdWriteTarget(MD_ALERTS));
export const GET = mdGet404;
