import { MD_TRANSLATIONS } from "@/app/lib/md/i18n";
import { mdCreateHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/translations/create — webc SERVE_CREATE(pos_translations, translation, …). The child tab has no standalone GET page.
export const POST = mdCreateHandler(mdWriteTarget(MD_TRANSLATIONS));
export const GET = mdGet404;
