import { MD_ALERTS } from "@/app/lib/md/alerts";
import { mdGet404, mdUpdateHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/alerts/:id/update — webc SERVE_UPDATE(pos_alerts, alert, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_ALERTS));
export const GET = mdGet404;
