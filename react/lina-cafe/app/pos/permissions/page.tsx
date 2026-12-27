import { MasterChildPage } from "@/app/ui/master-child";
import { MD_PERMISSIONS } from "@/app/lib/md/permissions";

// GET /pos/permissions — webc_pos serve_pos_permissions (permissions.c),
// master-only.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Permissions" };
}

export default async function PosPermissionsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_PERMISSIONS} searchParams={searchParams} />;
}
