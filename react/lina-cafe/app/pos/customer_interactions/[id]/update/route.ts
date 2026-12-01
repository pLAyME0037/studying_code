import {
  MD_CUSTOMER_INTERACTIONS,
  mdGet404,
  mdUpdateHandler,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/customer_interactions/:id/update — webc SERVE_UPDATE(pos_customer_interactions, interaction, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_CUSTOMER_INTERACTIONS));
export const GET = mdGet404;
