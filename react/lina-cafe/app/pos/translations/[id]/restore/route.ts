import { MD_TRANSLATIONS } from "@/app/lib/md/i18n";
import { mdGet404, mdRestoreHandler, mdWriteTarget } from "@/app/lib/master-child";

// POST /pos/translations/:id/restore — webc the restore half of SERVE_SOFT_DELETE(pos_translations, translation).
export const POST = mdRestoreHandler(mdWriteTarget(MD_TRANSLATIONS));
export const GET = mdGet404;
