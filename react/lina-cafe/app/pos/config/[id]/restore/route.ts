import { MD_CONFIG } from "@/app/lib/md/config";
import { mdGet404, mdRestoreHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/config/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_config, system_config).
export const POST = mdRestoreHandler(mdWriteTarget(MD_CONFIG));
export const GET = mdGet404;
