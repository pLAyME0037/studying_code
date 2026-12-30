import Link from "next/link";
import { MasterChildPage } from "@/app/ui/master-child";
import { MD_STOCKS } from "@/app/lib/md/stocks";

// GET /pos/stocks — webc_pos serve_pos_stocks (stocks.c) with the Ledger
// child tab.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Stock" };
}

export default async function PosStocksPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return (
    <MasterChildPage
      config={MD_STOCKS}
      searchParams={searchParams}
      toolbar={
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <a
            href="/pos/stocks/export"
            className="px-2 py-1.5 font-medium rounded bg-blue text-onbase"
          >
            Export CSV
          </a>
          <form method="GET" action="/pos/stocks/movements" className="flex items-center gap-2">
            <input
              type="date"
              name="from"
              className="px-2 py-1.5 border border-surface1 bg-surface0 rounded text-text"
            />
            <span className="text-subtext0">to</span>
            <input
              type="date"
              name="to"
              className="px-2 py-1.5 border border-surface1 bg-surface0 rounded text-text"
            />
            <button
              type="submit"
              className="px-2 py-1.5 font-medium rounded text-subtext0 hover:text-text hover:bg-surface0"
            >
              Export movements
            </button>
          </form>
          <form
            method="POST"
            action="/pos/stocks/import"
            encType="multipart/form-data"
            className="flex items-center gap-2"
          >
            <input
              type="file"
              name="csv"
              accept=".csv,text/csv"
              required
              className="text-xs"
            />
            <button
              type="submit"
              className="px-2 py-1.5 font-medium rounded bg-blue text-onbase"
            >
              Import CSV
            </button>
          </form>
          <Link
            href="/pos/stocks/provenance"
            className="px-2 py-1.5 font-medium rounded text-subtext0 hover:text-text hover:bg-surface0"
          >
            Audit trail
          </Link>
        </div>
      }
    />
  );
}
