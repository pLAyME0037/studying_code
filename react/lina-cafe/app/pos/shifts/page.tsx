import { MasterChildPage } from "@/app/ui/master-child";
import { MD_SHIFTS } from "@/app/lib/md/shifts";

// GET /pos/shifts — webc_pos serve_pos_shifts (shifts.c); the table behind
// the page is `cash`.
export const instant = false;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata() {
  return { title: "Shifts" };
}

export default async function PosShiftsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_SHIFTS} searchParams={searchParams} />;
}
