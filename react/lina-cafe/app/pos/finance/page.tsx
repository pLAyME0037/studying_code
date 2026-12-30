import { MasterChildPage } from "@/app/ui/master-child";
import { MD_FINANCE } from "@/app/lib/md/finance";
import { StatementBar } from "@/app/ui/statement-bar";
import Link from "next/link";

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
  return (
    <MasterChildPage
      config={MD_FINANCE}
      searchParams={searchParams}
      toolbar={
        <div>
          <StatementBar active="finance" />
          <div className="mb-2 flex gap-2 text-sm">
            <Link className="px-2 py-1.5 font-medium rounded bg-blue text-onbase" href="/pos/finance">Finance</Link>
            <Link className="px-2 py-1.5 font-medium rounded text-subtext0 hover:text-text hover:bg-surface0" href="/pos/finance/lines">Journal Lines</Link>
            <Link className="px-2 py-1.5 font-medium rounded text-subtext0 hover:text-text hover:bg-surface0" href="/pos/finance/periods">Fiscal Periods</Link>
          </div>
        </div>
      }
    />
  );
}
