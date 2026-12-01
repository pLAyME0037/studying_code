import { MD_ALERTS } from "@/app/lib/md/alerts";
import { mdDeleteHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/alerts/:id/delete — webc SERVE_SOFT_DELETE(pos_alerts, alert).
export const POST = mdDeleteHandler(mdWriteTarget(MD_ALERTS));
export const GET = mdGet404;
