import { MasterChildPage } from "@/app/ui/master-child";
import { MD_USERS } from "@/app/lib/md/users";

// GET /pos/users — webc_pos serve_pos_users (pos.c) with the Roles and
// Activity child tabs.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Users" };
}

export default async function PosUsersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_USERS} searchParams={searchParams} />;
}
