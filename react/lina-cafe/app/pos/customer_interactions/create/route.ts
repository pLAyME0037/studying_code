import {
  MD_CUSTOMER_INTERACTIONS,
  mdCreateHandler,
  mdGet404,
  mdWriteTarget,
} from "@/app/lib/master-child";

// POST /pos/customer_interactions/create — webc SERVE_CREATE(pos_customer_interactions, …); the child
// tab has no standalone GET page.
export const POST = mdCreateHandler(mdWriteTarget(MD_CUSTOMER_INTERACTIONS));
export const GET = mdGet404;
