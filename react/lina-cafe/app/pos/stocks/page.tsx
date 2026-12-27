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
  return <MasterChildPage config={MD_STOCKS} searchParams={searchParams} />;
}
