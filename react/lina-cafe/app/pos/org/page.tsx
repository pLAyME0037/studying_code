import { MasterChildPage } from "@/app/ui/master-child";
import { MD_ORG } from "@/app/lib/md/org";

// GET /pos/org — webc_pos serve_pos_org (org.c) with the Users child tab.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Org Units" };
}

export default async function PosOrgPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_ORG} searchParams={searchParams} />;
}
