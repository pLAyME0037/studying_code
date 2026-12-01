import { MD_CONFIG } from "@/app/lib/md/config";
import { mdCreateHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/config/create — webc SERVE_CREATE(pos_config, system_config, …).
export const POST = mdCreateHandler(mdWriteTarget(MD_CONFIG));
export const GET = mdGet404;
