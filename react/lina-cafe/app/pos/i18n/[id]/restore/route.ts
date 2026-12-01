import { MD_I18N } from "@/app/lib/md/i18n";
import { mdGet404, mdRestoreHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/i18n/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_i18n, language).
export const POST = mdRestoreHandler(mdWriteTarget(MD_I18N));
export const GET = mdGet404;
