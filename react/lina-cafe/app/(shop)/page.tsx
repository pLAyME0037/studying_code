/* eslint-disable @next/next/no-html-link-for-pages */
/* eslint-disable @next/next/no-img-element */
import { getI18n } from "@/app/lib/i18n";
import { queryAll, queryOne } from "@/app/lib/db";
import { money, firstGlyph, listQuery, shopName } from "@/app/lib/shop";
import { cartAdd } from "@/app/lib/actions";

// URL data (searchParams/params) awaits outside <Suspense> — opted into
// blocking navigations (Next 16 `instant = false`); the ~5ms server
// render matches webc_pos's per-request page build.
export const instant = false;

// GET / - catalog grid with category chips, search and plain ?page= links
// (webc_pos serve_shop_index + display/shop/index.h.tt).
const SHOP_PER_PAGE = 12;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return v[0] ?? "";
  return v ?? "";
}

export async function generateMetadata() {
  const { tr } = await getI18n();
  return { title: tr("shop.title_products", "ផលិតផល") };
}

type GridRow = {
  id: string;
  name: string;
  sku: string | null;
  price: unknown;
  cat: string | null;
  stock: unknown;
  image: string | null;
};

const BTN =
  "inline-flex items-center justify-center gap-[0.45rem] border font-semibold leading-[1.25] text-center no-underline whitespace-nowrap cursor-pointer transition-[filter,background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:translate-y-0";
const BTN_PRIMARY =
  "border-blue bg-blue px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-50 hover:brightness-[0.92]";
const BTN_NEUTRAL =
  "cat:border-gray-300 cat:bg-gray-100 px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-700 hover:border-blue hover:text-blue";
const BTN_SM = "px-[0.65rem]! py-[0.42rem]! text-[0.8125rem]!";
const BTN_GHOST =
  "border-transparent bg-transparent px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-600 cat:hover:bg-gray-300 cat:hover:text-gray-700";
const CHIP =
  "inline-flex shrink-0 items-center gap-[0.35rem] border cat:border-gray-300 cat:bg-gray-100 px-3 py-[0.45rem] text-sm leading-[1.2] whitespace-nowrap cat:text-gray-600 no-underline transition-[border-color,color,background-color] duration-150 hover:border-blue hover:text-blue data-[on=1]:border-blue data-[on=1]:bg-blue data-[on=1]:font-semibold data-[on=1]:text-onbase";
const CARD =
  "transition-[border-color,transform,box-shadow] duration-200 hover:-translate-y-[3px] hover:border-blue hover:shadow-[0_12px_26px_rgba(0,0,0,0.08)] dark:hover:shadow-[0_12px_26px_rgba(0,0,0,0.38)] [&_img]:transition-transform [&_img]:duration-300 hover:[&_img]:scale-[1.04] motion-reduce:transition-none motion-reduce:hover:translate-y-0 motion-reduce:[&_img]:transition-none motion-reduce:hover:[&_img]:scale-100 cat:bg-gray-100 border cat:border-gray-300 flex flex-col";

export default async function ShopIndex({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const { tr } = await getI18n();
  const name = await shopName();

  let q = first(sp.q);
  if (q.length > 100) q = q.slice(0, 100);
  const cat = first(sp.cat);
  const pageRaw = parseInt(first(sp.page), 10);
  let page = Number.isNaN(pageRaw) || pageRaw < 1 ? 1 : pageRaw;
  let offset = (page - 1) * SHOP_PER_PAGE;

  const pattern = q.length > 0 ? `%${q}%` : "%";

  // Category chips (active run highlighted).
  const chips = queryAll<{ id: string; name: string }>(
    "SELECT id, name FROM categories " +
      "WHERE deleted_at IS NULL ORDER BY name LIMIT 50;",
  ).map((c) => ({ id: String(c.id), name: String(c.name), on: c.id === cat }));

  const total = Number(
    queryOne<{ c: number | string }>(
      "SELECT COUNT(*) AS c FROM products p " +
        "JOIN categories c ON c.id = p.category_id " +
        "WHERE p.deleted_at IS NULL AND c.deleted_at IS NULL " +
        "AND (? = '' OR c.id = ?) " +
        "AND (? = '' OR p.name LIKE ? OR p.sku LIKE ?);",
      cat,
      cat,
      pattern,
      pattern,
      pattern,
    )?.c ?? 0,
  );
  const pages = Math.max(1, Math.ceil(total / SHOP_PER_PAGE));
  if (page > pages) {
    page = pages;
    offset = (page - 1) * SHOP_PER_PAGE;
  }

  const rows = queryAll<GridRow>(
    "SELECT p.id, p.name, p.sku, p.base_price, c.name AS cat, " +
      "COALESCE((SELECT SUM(s.quantity) FROM inventory_stocks s " +
      "          WHERE s.product_id = p.id AND s.deleted_at IS NULL), 0) AS stock, " +
      "(SELECT i.image FROM product_images i " +
      "  WHERE i.product_id = p.id AND i.deleted_at IS NULL " +
      "  ORDER BY i.sort_order, i.created_at LIMIT 1) AS image " +
      "FROM products p " +
      "JOIN categories c ON c.id = p.category_id " +
      "WHERE p.deleted_at IS NULL AND c.deleted_at IS NULL " +
      "AND (? = '' OR c.id = ?) " +
      "AND (? = '' OR p.name LIKE ? OR p.sku LIKE ?) " +
      "ORDER BY p.created_at DESC, p.id DESC " +
      "LIMIT ? OFFSET ?;",
    cat,
    cat,
    pattern,
    pattern,
    pattern,
    SHOP_PER_PAGE,
    offset,
  );

  const allLabel = tr("shop.all", "ទាំងអស់");
  const addLabel = tr("shop.add_to_cart", "ដាក់ក្នុងរទេះ");
  const outLabel = tr("shop.out_of_stock", "អស់ពីរាក់");
  const inStockLabel = tr("shop.in_stock", "នៅសល់: ");
  const pager = tr("shop.pager", "ទំព័រ %d/%d")
    .replace("%d", String(page))
    .replace("%d", String(pages));

  return (
    <>
      <section className="relative overflow-hidden bg-[linear-gradient(125deg,var(--ctp-blue),var(--ctp-mauve))] cat:text-gray-50 [&>*]:relative [&>*]:z-[1] after:pointer-events-none after:absolute after:inset-0 after:content-[''] after:bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.09)_0_1px,transparent_1px_18px)] px-4 py-6 sm:px-8 sm:py-8">
        <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-5">
          <div className="flex flex-col gap-3 min-w-0 flex-1">
            <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] opacity-80">
              {name}
            </span>
            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-[1.05]">
              {tr("shop.title_products", "ផលិតផល")}
            </h1>
            <form
              method="GET"
              action="/"
              className="flex flex-col sm:flex-row gap-2 w-full max-w-2xl"
            >
              <input
                name="q"
                defaultValue={q}
                placeholder={tr("shop.search.placeholder", "ស្វែងរកផលិតផល...")}
                className="border cat:border-gray-300 cat:bg-gray-50 px-3 py-[0.625rem] text-base leading-[1.35] cat:text-gray-700 transition-[border-color,box-shadow] duration-150 cat:placeholder:text-gray-500 focus:border-blue focus:outline-none focus:ring-1 focus:ring-blue focus:ring-inset flex-1 min-w-0 text-base"
              />
              <button className="inline-flex items-center justify-center gap-[0.45rem] border font-semibold leading-[1.25] text-center no-underline whitespace-nowrap cursor-pointer transition-[filter,background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:translate-y-0 cat:border-gray-50 cat:bg-gray-50 px-[0.9rem] py-[0.625rem] text-[0.9375rem] text-blue hover:brightness-[0.93] whitespace-nowrap">
                {tr("shop.search.button", "ស្វែងរក")}
              </button>
            </form>
          </div>
          <div className="shrink-0 flex items-center md:flex-col md:items-end justify-between gap-1 border cat:border-gray-50/25 bg-black/10 px-4 py-3 min-w-[8.5rem]">
            <span className="tabular-nums tracking-[-0.01em] text-4xl sm:text-5xl font-extrabold leading-none">
              {total}
            </span>
            <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] opacity-80">
              {tr("shop.title_products", "ផលិតផល")}
            </span>
          </div>
        </div>
      </section>

      <section className="border cat:border-gray-300 cat:bg-gray-100 p-3 sm:p-4 flex flex-col gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-block h-[1.05rem] w-1 shrink-0 bg-blue"></span>
          <h2 className="text-base sm:text-lg font-bold truncate">
            {tr("shop.title_products", "ផលិតផល")}
          </h2>
        </div>
        <div className="overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden flex items-center gap-1.5">
          <a
            href={listQuery("", q, 1)}
            className={CHIP}
            data-on={cat.length === 0 ? "1" : undefined}
            aria-current={cat.length === 0 ? "page" : undefined}
          >
            {allLabel}
          </a>
          {chips.map((chip) => (
            <a
              key={chip.id}
              href={listQuery(chip.id, q, 1)}
              className={CHIP}
              data-on={chip.on ? "1" : undefined}
              aria-current={chip.on ? "page" : undefined}
            >
              {chip.name}
            </a>
          ))}
        </div>
        {q.length > 0 && (
          <div className="flex items-center justify-between gap-2 flex-wrap border-t cat:border-gray-300 pt-2.5 text-sm">
            <span className="cat:text-gray-600">
              {tr("shop.results_for", "លទ្ធផលសម្រាប់")} &quot;{q}&quot;
            </span>
            <a href="/" className={`${BTN} ${BTN_GHOST} ${BTN_SM}`}>
              {tr("shop.clear_filters", "លុបតម្រង")}
            </a>
          </div>
        )}
      </section>

      {rows.length === 0 ? (
        <div className="border-dashed border cat:border-gray-300 cat:bg-gray-100 p-6 sm:p-10 flex flex-col items-center gap-4 text-center">
          <span className="inline-flex h-16 w-16 items-center justify-center border cat:border-gray-300 bg-blue/10 text-blue">
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="square"
              aria-hidden="true"
            >
              <path d="M4 7h16l-2 12H6L4 7Z" />
              <path d="M9 7V5a3 3 0 0 1 6 0v2" />
            </svg>
          </span>
          <div className="text-lg sm:text-xl font-extrabold">
            {tr("shop.no_products", "មិនមានផលិតផលទេ")}
          </div>
          <a href="/" className={`${BTN} ${BTN_PRIMARY}`}>
            {tr("shop.clear_filters", "លុបតម្រង")}
          </a>
        </div>
      ) : (
        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4">
          {rows.map((r) => {
            const id = String(r.id);
            const name = r.name ? String(r.name) : "";
            const price = Number(r.price ?? 0);
            const stock = Number(r.stock ?? 0);
            const out = stock <= 0;
            const stockText = out
              ? outLabel
              : inStockLabel + String(Math.trunc(stock));
            const img = r.image ? String(r.image) : "";
            return (
              <div key={id} className={CARD}>
                <a
                  href={`/product/${id}`}
                  className="bg-linear-to-br from-blue/15 to-mauve/15 relative h-40 sm:h-48 block overflow-hidden"
                >
                  {img !== "" ? (
                    <img
                      src={img}
                      alt={name}
                      loading="lazy"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="w-full h-full flex items-center justify-center cat:text-blue font-extrabold text-5xl opacity-70">
                      {firstGlyph(name)}
                    </span>
                  )}
                  {out && (
                    <span className="absolute top-0 left-0 cat:bg-red cat:text-gray-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wider">
                      {outLabel}
                    </span>
                  )}
                </a>
                <div className="p-3 flex flex-col gap-1.5 flex-1">
                  <a
                    href={`/product/${id}`}
                    className="font-semibold text-sm sm:text-base cat:hover:text-blue leading-snug line-clamp-2"
                  >
                    {name}
                  </a>
                  <div className="text-sm cat:text-gray-500 truncate">
                    {r.sku} · {r.cat}
                  </div>
                  <div className="tabular-nums tracking-[-0.01em] text-base sm:text-lg font-extrabold cat:text-blue">
                    {money(price)}
                  </div>
                  <div
                    className={`pt-1 text-xs font-semibold flex items-center gap-1.5 ${
                      out ? "cat:text-red" : "cat:text-green"
                    }`}
                  >
                    <span
                      className={`w-1.5 h-1.5 inline-block shrink-0 ${
                        out ? "cat:bg-red" : "cat:bg-green"
                      }`}
                    ></span>
                    {stockText}
                  </div>
                </div>
                <form action={cartAdd} className="border-t cat:border-gray-300 p-2">
                  <input type="hidden" name="product_id" value={id} />
                  <input type="hidden" name="redirect" value="/" />
                  <button
                    className={`${BTN} ${BTN_PRIMARY} ${BTN_SM} w-full`}
                    disabled={out}
                  >
                    {addLabel}
                  </button>
                </form>
              </div>
            );
          })}
        </div>
      )}

      {pages > 1 && (
        <nav className="flex items-center justify-center gap-2 py-1">
          {page > 1 && (
            <a
              href={listQuery(cat, q, page - 1)}
              className={`${BTN} ${BTN_NEUTRAL} ${BTN_SM}`}
              aria-label="Previous"
            >
              «
            </a>
          )}
          <span className="px-3 py-1.5 border cat:border-gray-300 cat:bg-gray-100 text-sm font-semibold cat:text-gray-700">
            {pager}
          </span>
          {page < pages && (
            <a
              href={listQuery(cat, q, page + 1)}
              className={`${BTN} ${BTN_NEUTRAL} ${BTN_SM}`}
              aria-label="Next"
            >
              »
            </a>
          )}
        </nav>
      )}
    </>
  );
}
