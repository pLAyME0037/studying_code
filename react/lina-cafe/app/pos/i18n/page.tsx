import { MasterChildPage } from "@/app/ui/master-child";
import { MD_I18N } from "@/app/lib/md/i18n";

// GET /pos/i18n — webc_pos serve_pos_i18n (i18n.c) with the Strings
// (translations) child tab.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Languages" };
}

export default async function PosI18nPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_I18N} searchParams={searchParams} />;
}
