import { MasterChildPage } from "@/app/ui/master-child";
import { MD_ROLES } from "@/app/lib/md/roles";

// GET /pos/roles — webc_pos serve_pos_roles (roles.c) with the Permissions
// and Members child tabs.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Roles" };
}

export default async function PosRolesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_ROLES} searchParams={searchParams} />;
}
