import { MasterChildPage } from "@/app/ui/master-child";
import { MD_ORDERS } from "@/app/lib/md/orders";

// GET /pos/orders — webc_pos serve_pos_orders (orders.c) with the Items,
// Payments and Delivery child tabs.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Orders" };
}

export default async function PosOrdersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_ORDERS} searchParams={searchParams} />;
}
