import { MD_I18N } from "@/app/lib/md/i18n";
import { mdGet404, mdUpdateHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/i18n/:id/update — webc SERVE_UPDATE(pos_i18n, language, …).
export const POST = mdUpdateHandler(mdWriteTarget(MD_I18N));
export const GET = mdGet404;
