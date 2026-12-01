import { MD_PERMISSIONS } from "@/app/lib/md/permissions";
import { mdCreateHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/permissions/create — webc SERVE_CREATE(pos_permissions, permission, …).
export const POST = mdCreateHandler(mdWriteTarget(MD_PERMISSIONS));
export const GET = mdGet404;
