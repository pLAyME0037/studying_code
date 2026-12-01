import { MD_CONFIG } from "@/app/lib/md/config";
import { mdGet404, mdUpdateHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/config/:id/update — webc SERVE_UPDATE(pos_config, system_config, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_CONFIG));
export const GET = mdGet404;
