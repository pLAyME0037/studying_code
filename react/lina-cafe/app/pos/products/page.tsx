import { MasterChildPage } from "@/app/ui/master-child";
import { MD_PRODUCTS } from "@/app/lib/md/products";

// GET /pos/products — webc_pos serve_pos_products (products.c) with the
// Variants, Stock and Pictures child tabs.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Products" };
}

export default async function PosProductsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_PRODUCTS} searchParams={searchParams} />;
}
