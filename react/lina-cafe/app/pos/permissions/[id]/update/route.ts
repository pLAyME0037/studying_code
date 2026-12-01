import { MD_PERMISSIONS } from "@/app/lib/md/permissions";
import { mdGet404, mdUpdateHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/permissions/:id/update — webc SERVE_UPDATE(pos_permissions, permission, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_PERMISSIONS));
export const GET = mdGet404;
