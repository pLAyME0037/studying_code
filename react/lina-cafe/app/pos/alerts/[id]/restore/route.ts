import { MD_ALERTS } from "@/app/lib/md/alerts";
import { mdGet404, mdRestoreHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/alerts/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_alerts, alert).
export const POST = mdRestoreHandler(mdWriteTarget(MD_ALERTS));
export const GET = mdGet404;
