import { MD_TRANSLATIONS } from "@/app/lib/md/i18n";
import { mdGet404, mdUpdateHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/translations/:id/update — webc SERVE_UPDATE(pos_translations, translation, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_TRANSLATIONS));
export const GET = mdGet404;
