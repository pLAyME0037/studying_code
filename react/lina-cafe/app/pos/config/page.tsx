import { MasterChildPage } from "@/app/ui/master-child";
import { MD_CONFIG } from "@/app/lib/md/config";

// GET /pos/config — webc_pos serve_pos_config (config.c) over
// system_configs, master-only.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Configs" };
}

export default async function PosConfigPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_CONFIG} searchParams={searchParams} />;
}
