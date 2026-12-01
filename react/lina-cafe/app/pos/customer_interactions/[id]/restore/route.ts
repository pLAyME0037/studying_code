import {
  MD_CUSTOMER_INTERACTIONS,
  mdGet404,
  mdRestoreHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/customer_interactions/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_customer_interactions, interaction).
export const POST = mdRestoreHandler(mdWriteTarget(MD_CUSTOMER_INTERACTIONS));
export const GET = mdGet404;
