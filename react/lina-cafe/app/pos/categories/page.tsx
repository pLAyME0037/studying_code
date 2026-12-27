import { MasterChildPage } from "@/app/ui/master-child";
import { MD_CATEGORIES } from "@/app/lib/md/categories";

// GET /pos/categories — webc_pos serve_pos_categories (categories.c) with the
// Products child tab.
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export const instant = false;

export async function generateMetadata() {
  return { title: "Categories" };
}

export default async function PosCategoriesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  return <MasterChildPage config={MD_CATEGORIES} searchParams={searchParams} />;
}
