import { MD_TRANSLATIONS } from "@/app/lib/md/i18n";
import { mdDeleteHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/translations/:id/delete — webc SERVE_SOFT_DELETE(pos_translations, translation).
export const POST = mdDeleteHandler(mdWriteTarget(MD_TRANSLATIONS));
export const GET = mdGet404;
