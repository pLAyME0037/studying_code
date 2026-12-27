import { MasterChildPage } from "@/app/ui/master-child";
import { MD_FINANCE } from "@/app/lib/md/finance";

// GET /pos/finance — webc_pos serve_pos_finance (finance.c): the
// financial_ledgers read-only view (soft-deleted rows behind ?deleted=1),
// no children, no write routes registered.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Finance" };
}

export default async function PosFinancePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_FINANCE} searchParams={searchParams} />;
}
