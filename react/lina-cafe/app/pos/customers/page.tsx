import { MasterChildPage } from "@/app/ui/master-child";
import { MD_CUSTOMERS } from "@/app/lib/md/customers";

// GET /pos/customers — webc_pos serve_pos_customers (customers.c) with the
// Users and Activity child tabs.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Customers" };
}

export default async function PosCustomersPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_CUSTOMERS} searchParams={searchParams} />;
}
