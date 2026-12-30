/* eslint-disable @next/next/no-html-link-for-pages */
/* eslint-disable @next/next/no-img-element */
import { getI18n } from "@/app/lib/i18n";
import { loadCart } from "@/app/lib/cart";
import { firstGlyph, money, shopName } from "@/app/lib/shop";
import { cartRemove, cartUpdate } from "@/app/lib/actions";

// GET /cart — webc_pos serve_shop_cart + display/shop/cart.h.tt. Lines come
// from the cookie cart (invalid product ids render nothing, subtotal counts
// valid lines only).
export async function generateMetadata() {
  const { tr } = await getI18n();
  return { title: tr("cart.title", "រទេះទំនិញ") };
}

const BTN =
  "inline-flex items-center justify-center gap-[0.45rem] border font-semibold leading-[1.25] text-center no-underline whitespace-nowrap cursor-pointer transition-[filter,background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:translate-y-0";
const BTN_PRIMARY =
  "border-blue bg-blue px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-50 hover:brightness-[0.92]";
const BTN_NEUTRAL =
  "cat:border-gray-300 cat:bg-gray-100 px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-700 hover:border-blue hover:text-blue";
const BTN_SM = "px-[0.65rem]! py-[0.42rem]! text-[0.8125rem]!";
const BTN_GHOST =
  "border-transparent bg-transparent px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-600 cat:hover:bg-gray-300 cat:hover:text-gray-700";

export default async function CartPage() {
  const { tr } = await getI18n();
  const name = await shopName();
  const cart = await loadCart();
  const lines = cart.items.filter((it) => it.valid);

  const tContinue = tr("cart.continue", "បន្តទិញ");

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <div className="flex flex-col gap-3 border-b cat:border-gray-300 pb-3">
        <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] font-bold uppercase tracking-[0.06em] cat:text-gray-500">
          <span className="inline-flex items-center gap-[0.45rem] border cat:border-gray-300 cat:bg-gray-100 px-[0.55rem] py-[0.35rem] cat:text-gray-600 no-underline transition-colors hover:border-blue hover:text-blue border-blue! bg-blue! cat:text-onbase! [&>span:first-child]:bg-onbase/25 [&>span:first-child]:text-onbase">
            <span className="inline-flex h-[1.15rem] w-[1.15rem] items-center justify-center cat:bg-gray-300 text-[0.65rem] tracking-normal cat:text-gray-700">
              1
            </span>
            <span>{tr("cart.title", "រទេះទំនិញ")}</span>
          </span>
          <span className="tracking-normal cat:text-gray-400" aria-hidden="true">
            →
          </span>
          <span className="inline-flex items-center gap-[0.45rem] border cat:border-gray-300 cat:bg-gray-100 px-[0.55rem] py-[0.35rem] cat:text-gray-600 no-underline transition-colors hover:border-blue hover:text-blue">
            <span className="inline-flex h-[1.15rem] w-[1.15rem] items-center justify-center cat:bg-gray-300 text-[0.65rem] tracking-normal cat:text-gray-700">
              2
            </span>
            <span>{tr("checkout.page_title", "ការបង់ប្រាក់")}</span>
          </span>
        </div>
        <div className="flex items-end justify-between gap-3 flex-wrap">
          <div className="flex flex-col gap-0.5">
            <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] cat:text-gray-500">
              {name}
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              {tr("cart.title", "រទេះទំនិញ")}
            </h1>
          </div>
          <a href="/" className={`${BTN} ${BTN_NEUTRAL} ${BTN_SM}`}>
            {tContinue}
          </a>
        </div>
      </div>

      {lines.length === 0 ? (
        <div className="border cat:border-gray-300 cat:bg-gray-100 border-dashed p-6 sm:p-10 flex flex-col items-center gap-4 text-center">
          <span className="inline-flex h-16 w-16 items-center justify-center border cat:border-gray-300 bg-blue/10 text-blue">
            <svg
              width="28"
              height="28"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
              strokeLinecap="square"
              strokeLinejoin="miter"
              aria-hidden="true"
            >
              <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
              <path d="M3 6h18" />
              <path d="M16 10a4 4 0 0 1-8 0" />
            </svg>
          </span>
          <div className="text-lg sm:text-xl font-extrabold">
            {tr("cart.empty", "រទេះទំនិញទំនេរ")}
          </div>
          <a href="/" className={`${BTN} ${BTN_PRIMARY}`}>
            {tr("cart.view_products", "មើលផលិតផល")}
          </a>
        </div>
      ) : (
        <div className="grid lg:grid-cols-3 gap-4 items-start">
          <div className="lg:col-span-2 border cat:border-gray-300 cat:bg-gray-100 border-t-2! border-t-blue! flex flex-col">
            <div className="px-3 sm:px-4 py-3 border-b cat:border-gray-300 flex items-center justify-between gap-2">
              <span className="text-sm font-bold cat:text-gray-700">
                {tr("cart.title", "រទេះទំនិញ")}
              </span>
              <span className="inline-flex items-center gap-[0.35rem] border cat:border-gray-300 cat:bg-gray-100 px-2 py-1 text-xs font-bold leading-[1.2] cat:text-gray-600 border-blue/35! bg-blue/10! text-blue!">
                {lines.length}
              </span>
            </div>
            {lines.map((it) => {
              const low = it.qty > it.stock;
              return (
                <div
                  key={it.id}
                  data-cart-row
                  className="px-3 sm:px-4 py-3 border-b cat:border-gray-300 flex flex-col gap-3 sm:flex-row sm:items-center"
                >
                  <a
                    href={`/product/${it.id}`}
                    className="bg-linear-to-br from-blue/15 to-mauve/15 border cat:border-gray-300 w-16 h-16 sm:w-20 sm:h-20 shrink-0 overflow-hidden flex items-center justify-center"
                  >
                    {it.image !== "" ? (
                      <img
                        src={it.image}
                        alt={it.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <span className="cat:text-blue font-extrabold text-2xl">
                        {firstGlyph(it.name)}
                      </span>
                    )}
                  </a>
                  <div className="min-w-0 flex-1 flex flex-col gap-1">
                    <a
                      href={`/product/${it.id}`}
                      className="font-semibold text-base cat:hover:text-blue leading-snug line-clamp-2"
                    >
                      {it.name}
                    </a>
                    <div className="text-xs cat:text-gray-500">
                      {it.sku} · {money(it.price)}
                    </div>
                    {low && (
                      <span className="inline-flex items-center gap-[0.35rem] border cat:border-gray-300 cat:bg-gray-100 px-2 py-1 text-xs font-bold leading-[1.2] cat:text-gray-600 border-red/35! bg-red/10! text-red! self-start">
                        {tr("cart.low_stock", "ស្តុកមិនគ្រប់គ្រាន់")}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center justify-between sm:justify-end gap-3 flex-wrap">
                    <form
                      action={cartUpdate}
                      className="flex items-center gap-1.5"
                    >
                      <input type="hidden" name="product_id" value={it.id} />
                      <input type="hidden" name="redirect" value="/cart" />
                      <input
                        type="number"
                        name="qty"
                        defaultValue={it.qty}
                        min={0}
                        aria-label="Quantity"
                        className="border cat:border-gray-300 cat:bg-gray-50 px-3 py-[0.625rem] text-base leading-[1.35] cat:text-gray-700 transition-[border-color,box-shadow] duration-150 cat:placeholder:text-gray-500 focus:border-blue focus:outline-none focus:ring-1 focus:ring-blue focus:ring-inset px-[0.4rem]! text-center font-bold w-[4.25rem]! py-[0.45rem]!"
                      />
                      <button className={`${BTN} ${BTN_NEUTRAL} ${BTN_SM}`}>
                        {tr("cart.edit", "កែ")}
                      </button>
                    </form>
                    <div className="tabular-nums tracking-[-0.01em] text-base min-w-20 text-left sm:text-right font-extrabold cat:text-gray-700">
                      {money(it.price * it.qty)}
                    </div>
                    <form action={cartRemove}>
                      <input type="hidden" name="product_id" value={it.id} />
                      <button
                        className={`${BTN} ${BTN_GHOST} ${BTN_SM} cat:text-red`}
                      >
                        {tr("cart.remove", "លុប")}
                      </button>
                    </form>
                  </div>
                </div>
              );
            })}
          </div>

          <aside className="border cat:border-gray-300 cat:bg-gray-100 p-4 flex flex-col gap-4 lg:sticky lg:top-32">
            <div className="flex items-center gap-2">
              <span className="inline-block h-[1.05rem] w-1 shrink-0 bg-blue"></span>
              <h2 className="text-base font-extrabold">
                {tr("cart.subtotal", "សរុប")}
              </h2>
            </div>
            <div className="flex items-end justify-between gap-3 border-t cat:border-gray-300 pt-4">
              <span className="text-sm font-semibold cat:text-gray-600">
                {tr("cart.subtotal", "សរុប")}
              </span>
              <span className="tabular-nums tracking-[-0.01em] text-2xl font-extrabold cat:text-blue">
                {money(cart.subtotal)}
              </span>
            </div>
            <a
              href="/checkout"
              className={`${BTN} ${BTN_PRIMARY} px-[1.1rem]! py-[0.8rem]! text-base! w-full`}
            >
              {tr("cart.checkout", "បង់ប្រាក់")}
              <span aria-hidden="true">→</span>
            </a>
            <a href="/" className={`${BTN} ${BTN_NEUTRAL} w-full`}>
              {tContinue}
            </a>
          </aside>
        </div>
      )}
    </div>
  );
}
