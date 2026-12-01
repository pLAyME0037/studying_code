import { MD_I18N } from "@/app/lib/md/i18n";
import { mdCreateHandler, mdGet404, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/i18n/create — webc SERVE_CREATE(pos_i18n, language, …).
export const POST = mdCreateHandler(mdWriteTarget(MD_I18N));
export const GET = mdGet404;
