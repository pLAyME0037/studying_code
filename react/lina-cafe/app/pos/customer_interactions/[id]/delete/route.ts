import {
  MD_CUSTOMER_INTERACTIONS,
  mdGet404,
  mdDeleteHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/customer_interactions/:id/delete — webc SERVE_SOFT_DELETE(pos_customer_interactions, interaction).
export const POST = mdDeleteHandler(mdWriteTarget(MD_CUSTOMER_INTERACTIONS));
export const GET = mdGet404;
