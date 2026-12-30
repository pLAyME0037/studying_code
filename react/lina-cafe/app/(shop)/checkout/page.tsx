/* eslint-disable @next/next/no-img-element */
import { redirect } from "next/navigation";
import { getI18n } from "@/app/lib/i18n";
import { loadCart } from "@/app/lib/cart";
import { firstGlyph, money, shopName } from "@/app/lib/shop";
import { checkout } from "@/app/lib/actions";

// URL data (searchParams/params) awaits outside <Suspense> — opted into
// blocking navigations (Next 16 `instant = false`); the ~5ms server
// render matches webc_pos's per-request page build.
export const instant = false;

// GET /checkout — summary + guest contact form (webc_pos serve_shop_checkout
// + display/shop/checkout.h.tt). An empty cart sends you back to /cart; a
// failed POST comes back as ?e=<key> with the fields preserved (the C code
// re-renders in place; here the state rides the query string).
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function first(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return v[0] ?? "";
  return v ?? "";
}

// Failure keys the POST action can send back -> the same tr() fallbacks as
// checkout.c (webc_pos translates them at fail time).
const ERR_FALLBACKS: Record<string, string> = {
  err_name: "សូមបំពេញឈ្មោះ",
  err_phone: "សូមបញ្ចូលលេខទូរស័ព្ទត្រឹមត្រូវ",
  err_address: "សូមបំពេញអាសយដ្ឋាន",
  err_org: "មិនអាចកំណត់ហាងបានទេ",
  err_customer: "មិនអាចបង្កើតគណនីអតិថិជនបានទេ",
  err_link: "មិនអាចភ្ជាប់គណនីអតិថិជនបានទេ",
  err_save_order: "មិនអាចរក្សាទុកការបញ្ជាទិញបានទេ",
  err_save_line: "មិនអាចរក្សាទុកខ្សែទំនិញបានទេ",
  err_read_stock: "មិនអាចអានស្តុកបានទេ",
  err_low_stock: "ស្តុកមិនគ្រប់គ្រាន់សម្រាប់ការបញ្ជាទិញនេះ",
  err_dec_stock: "មិនអាចកែប្រែស្តុកបានទេ",
  err_ledger: "មិនអាចកត់ត្រាបញ្ជីស្តុកបានទេ",
  err_delivery: "មិនអាចកំណត់ការដឹកជញ្ជូនបានទេ",
};

export async function generateMetadata() {
  const { tr } = await getI18n();
  return { title: tr("checkout.page_title", "ការបង់ប្រាក់") };
}

const BTN =
  "inline-flex items-center justify-center gap-[0.45rem] border font-semibold leading-[1.25] text-center no-underline whitespace-nowrap cursor-pointer transition-[filter,background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:translate-y-0";
const BTN_PRIMARY =
  "border-blue bg-blue px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-50 hover:brightness-[0.92]";
const BTN_NEUTRAL =
  "cat:border-gray-300 cat:bg-gray-100 px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-700 hover:border-blue hover:text-blue";
const BTN_SM = "px-[0.65rem]! py-[0.42rem]! text-[0.8125rem]!";
const INPUT =
  "border cat:border-gray-300 cat:bg-gray-50 px-3 py-[0.625rem] text-base leading-[1.35] cat:text-gray-700 transition-[border-color,box-shadow] duration-150 cat:placeholder:text-gray-500 focus:border-blue focus:outline-none focus:ring-1 focus:ring-blue focus:ring-inset w-full text-base";

export default async function CheckoutPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const { tr } = await getI18n();
  const name = await shopName();
  const cart = await loadCart();
  if (cart.live === 0) redirect("/cart");

  const lines = cart.items.filter((it) => it.valid);

  const errKey = first(sp.e);
  let err: string | null = null;
  if (errKey && ERR_FALLBACKS[errKey]) {
    err = tr(`checkout.${errKey}`, ERR_FALLBACKS[errKey]);
  }

  const custName = first(sp.name);
  const phone = first(sp.phone);
  const address = first(sp.address);
  const note = first(sp.note);

  return (
    <div className="flex flex-col gap-4 sm:gap-5">
      <div className="flex flex-col gap-3 border-b cat:border-gray-300 pb-3">
        <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] font-bold uppercase tracking-[0.06em] cat:text-gray-500">
          <a
            href="/cart"
            className="inline-flex items-center gap-[0.45rem] border cat:border-gray-300 cat:bg-gray-100 px-[0.55rem] py-[0.35rem] cat:text-gray-600 no-underline transition-colors hover:border-blue hover:text-blue"
          >
            <span className="inline-flex h-[1.15rem] w-[1.15rem] items-center justify-center cat:bg-gray-300 text-[0.65rem] tracking-normal cat:text-gray-700">
              1
            </span>
            <span>{tr("cart.title", "រទេះទំនិញ")}</span>
          </a>
          <span className="tracking-normal cat:text-gray-400" aria-hidden="true">
            →
          </span>
          <span className="inline-flex items-center gap-[0.45rem] border cat:border-gray-300 cat:bg-gray-100 px-[0.55rem] py-[0.35rem] cat:text-gray-600 no-underline transition-colors hover:border-blue hover:text-blue border-blue! bg-blue! cat:text-onbase! [&>span:first-child]:bg-onbase/25 [&>span:first-child]:text-onbase">
            <span className="inline-flex h-[1.15rem] w-[1.15rem] items-center justify-center cat:bg-gray-300 text-[0.65rem] tracking-normal cat:text-gray-700">
              2
            </span>
            <span>{tr("checkout.page_title", "ការបង់ប្រាក់")}</span>
          </span>
        </div>
        <div className="flex flex-col gap-0.5">
          <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] cat:text-gray-500">
            {name}
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">
            {tr("checkout.page_title", "ការបង់ប្រាក់")}
          </h1>
        </div>
      </div>

      <div className="grid lg:grid-cols-5 gap-4 items-start">
        <div className="lg:col-span-3 border cat:border-gray-300 cat:bg-gray-100 border-t-2! border-t-blue! flex flex-col">
          <div className="px-3 sm:px-5 py-3 border-b cat:border-gray-300 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="inline-block h-[1.05rem] w-1 shrink-0 bg-blue"></span>
              <h2 className="text-base font-extrabold">
                {tr("checkout.page_title", "ការបង់ប្រាក់")}
              </h2>
            </div>
            <span className="inline-flex items-center gap-[0.35rem] border cat:border-gray-300 cat:bg-gray-100 px-2 py-1 text-xs font-bold leading-[1.2] cat:text-gray-600 border-blue/35! bg-blue/10! text-blue!">
              {lines.length}
            </span>
          </div>
          <form
            action={checkout}
            data-checkout-form
            className="p-3 sm:p-5 flex flex-col gap-4"
          >
            {err && (
              <div
                data-checkout-error
                className="border-l-[3px] border-red bg-red/10 px-3 py-2.5 text-sm font-medium leading-[1.4] text-red"
              >
                {err}
              </div>
            )}
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="flex flex-col gap-1 text-sm font-medium cat:text-gray-600">
                <span>{tr("checkout.label_name", "ឈ្មោះ")}</span>
                <input
                  name="name"
                  required
                  defaultValue={custName}
                  autoComplete="name"
                  className={INPUT}
                />
              </label>
              <label className="flex flex-col gap-1 text-sm font-medium cat:text-gray-600">
                <span>{tr("checkout.label_phone", "លេខទូរស័ព្ទ")}</span>
                <input
                  name="phone"
                  type="tel"
                  required
                  defaultValue={phone}
                  autoComplete="tel"
                  className={INPUT}
                />
              </label>
            </div>
            <label className="flex flex-col gap-1 text-sm font-medium cat:text-gray-600">
              <span>{tr("checkout.label_address", "អាសយដ្ឋាន")}</span>
              <input
                name="address"
                required
                defaultValue={address}
                autoComplete="street-address"
                className={INPUT}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm font-medium cat:text-gray-600">
              <span>{tr("checkout.label_note", "មតិ (ស្រេចចិត្ត)")}</span>
              <input name="note" defaultValue={note} className={INPUT} />
            </label>
            <div className="border-t cat:border-gray-300 pt-4 flex flex-col gap-3">
              <div className="flex items-end justify-between gap-3">
                <span className="text-sm font-semibold cat:text-gray-600">
                  {tr("checkout.total_due", "សរុបត្រូវបង់")}
                </span>
                <span className="tabular-nums tracking-[-0.01em] text-2xl font-extrabold cat:text-blue">
                  {money(cart.subtotal)}
                </span>
              </div>
              <button
                className={`${BTN} ${BTN_PRIMARY} px-[1.1rem]! py-[0.8rem]! text-base! w-full`}
              >
                {tr("checkout.submit", "បញ្ជាទិញ")}
                <span aria-hidden="true">→</span>
              </button>
            </div>
          </form>
        </div>

        <aside className="lg:col-span-2 border cat:border-gray-300 cat:bg-gray-100 p-4 flex flex-col gap-3 lg:sticky lg:top-32">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span className="inline-block h-[1.05rem] w-1 shrink-0 bg-blue"></span>
              <h2 className="text-base font-extrabold truncate">
                {tr("checkout.order_title", "ការបញ្ជាទិញរបស់អ្នក")}
              </h2>
            </div>
          </div>
          <div className="flex flex-col">
            {lines.map((it) => (
              <div
                key={it.id}
                className="py-2.5 border-t cat:border-gray-300 flex items-center gap-3"
              >
                <a
                  href={`/product/${it.id}`}
                  className="bg-linear-to-br from-blue/15 to-mauve/15 border cat:border-gray-300 w-12 h-12 shrink-0 overflow-hidden flex items-center justify-center"
                >
                  {it.image !== "" ? (
                    <img
                      src={it.image}
                      alt={it.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="cat:text-blue font-extrabold text-lg">
                      {firstGlyph(it.name)}
                    </span>
                  )}
                </a>
                <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                  <div className="text-sm font-semibold cat:text-gray-700 truncate">
                    {it.name}
                  </div>
                  <div className="text-xs cat:text-gray-500 truncate">
                    {it.sku} × {it.qty}
                  </div>
                </div>
                <div className="text-sm font-bold cat:text-gray-700 whitespace-nowrap tabular-nums tracking-[-0.01em]">
                  {money(it.price * it.qty)}
                </div>
              </div>
            ))}
          </div>
          <div className="flex items-center justify-between gap-3 border-t cat:border-gray-300 pt-3">
            <span className="text-sm font-semibold cat:text-gray-600">
              {tr("checkout.total", "សរុប")}
            </span>
            <span className="tabular-nums tracking-[-0.01em] text-lg font-extrabold cat:text-blue">
              {money(cart.subtotal)}
            </span>
          </div>
          <a href="/cart" className={`${BTN} ${BTN_NEUTRAL} ${BTN_SM} w-full`}>
            {tr("cart.title", "រទេះទំនិញ")}
          </a>
        </aside>
      </div>
    </div>
  );
}
