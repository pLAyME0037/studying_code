import { MD_CONFIG } from "@/app/lib/md/config";
import { mdDeleteHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/config/:id/delete — webc SERVE_SOFT_DELETE(pos_config, system_config).
export const POST = mdDeleteHandler(mdWriteTarget(MD_CONFIG));
export const GET = mdGet404;
