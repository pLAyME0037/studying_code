import { MD_I18N } from "@/app/lib/md/i18n";
import { mdDeleteHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/i18n/:id/delete — webc SERVE_SOFT_DELETE(pos_i18n, language).
export const POST = mdDeleteHandler(mdWriteTarget(MD_I18N));
export const GET = mdGet404;
