import { MasterChildPage } from "@/app/ui/master-child";
import { MD_STAFF } from "@/app/lib/md/staff";

// GET /pos/staff — webc_pos serve_pos_staff (staff.c) with the Shifts
// (cash) child tab.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Staff" };
}

export default async function PosStaffPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_STAFF} searchParams={searchParams} />;
}
