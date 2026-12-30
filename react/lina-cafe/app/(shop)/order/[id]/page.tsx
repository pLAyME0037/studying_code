/* eslint-disable @next/next/no-html-link-for-pages */
import { cache } from "react";
import { notFound } from "next/navigation";
import { getI18n } from "@/app/lib/i18n";
import { queryAll, queryOne } from "@/app/lib/db";
import { money, shopName, statusLabel } from "@/app/lib/shop";

// URL data (searchParams/params) awaits outside <Suspense> — opted into
// blocking navigations (Next 16 `instant = false`); the ~5ms server
// render matches webc_pos's per-request page build.
export const instant = false;

// GET /order/<id> — guest confirmation; the uuid id is the unguessable
// token (webc_pos serve_shop_order + display/shop/order.h.tt).
type PageProps = { params: Promise<{ id: string }> };

// One round trip per section; cache() shares the rows between
// generateMetadata (<title> = order number) and the page body.
const loadOrder = cache((id: string) => {
  const o = queryOne<Record<string, unknown>>(
    "SELECT o.order_number, COALESCE(o.order_status_dict_id, '') AS status, " +
      "o.total_amount, o.created_at, " +
      "COALESCE((SELECT recipient_name FROM deliveries " +
      "          WHERE order_id = o.id LIMIT 1), '') AS rname, " +
      "COALESCE((SELECT recipient_phone FROM deliveries " +
      "          WHERE order_id = o.id LIMIT 1), '') AS rphone, " +
      "COALESCE((SELECT delivery_address FROM deliveries " +
      "          WHERE order_id = o.id LIMIT 1), '') AS raddr " +
      "FROM orders o WHERE o.id = ? AND o.deleted_at IS NULL;",
    id,
  );
  if (!o) return null;

  const lines = queryAll<{
    name: unknown;
    quantity: unknown;
    total_line: unknown;
  }>(
    "SELECT p.name, oi.unit_price, oi.quantity, oi.total_line " +
      "FROM order_items oi JOIN products p ON p.id = oi.product_id " +
      "WHERE oi.order_id = ? AND oi.deleted_at IS NULL " +
      "ORDER BY oi.created_at, oi.id;",
    id,
  );
  return { o, lines };
});

export async function generateMetadata({ params }: PageProps) {
  const { id } = await params;
  const data = loadOrder(id);
  // Pre-flush: missing order -> real 404 status (see product page note).
  if (!data) notFound();
  return { title: String(data.o.order_number ?? "") };
}

const BTN =
  "inline-flex items-center justify-center gap-[0.45rem] border font-semibold leading-[1.25] text-center no-underline whitespace-nowrap cursor-pointer transition-[filter,background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:translate-y-0";
const BTN_PRIMARY =
  "border-blue bg-blue px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-50 hover:brightness-[0.92]";
const BTN_NEUTRAL =
  "cat:border-gray-300 cat:bg-gray-100 px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-700 hover:border-blue hover:text-blue";

export default async function OrderPage({ params }: PageProps) {
  const { id } = await params;
  const { tr } = await getI18n();
  const name = await shopName();

  const data = loadOrder(id);
  if (!data) notFound();
  const { o, lines } = data;

  const number = o.order_number ? String(o.order_number) : "";
  const status = o.status ? String(o.status) : "";
  const total = Number(o.total_amount ?? 0);
  const created = o.created_at ? String(o.created_at) : "";
  const rname = o.rname ? String(o.rname) : "";
  const rphone = o.rphone ? String(o.rphone) : "";
  const raddr = o.raddr ? String(o.raddr) : "";

  return (
    <div className="w-full max-w-3xl self-center flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] cat:text-gray-500">
          {name}
        </span>
        <div className="flex flex-wrap items-center gap-2 text-[0.6875rem] font-bold uppercase tracking-[0.06em] cat:text-gray-500">
          <span className="inline-flex items-center gap-[0.45rem] border cat:border-gray-300 cat:bg-gray-100 px-[0.55rem] py-[0.35rem] cat:text-gray-600 no-underline transition-colors hover:border-blue hover:text-blue border-green! text-green! [&>span:first-child]:bg-green [&>span:first-child]:text-onbase">
            <span className="inline-flex h-[1.15rem] w-[1.15rem] items-center justify-center cat:bg-gray-300 text-[0.65rem] tracking-normal cat:text-gray-700">
              ✓
            </span>
            <span>{tr("checkout.page_title", "ការបង់ប្រាក់")}</span>
          </span>
          <span className="tracking-normal cat:text-gray-400" aria-hidden="true">
            →
          </span>
          <span className="inline-flex items-center gap-[0.45rem] border cat:border-gray-300 cat:bg-gray-100 px-[0.55rem] py-[0.35rem] cat:text-gray-600 no-underline transition-colors hover:border-blue hover:text-blue border-blue! bg-blue! cat:text-onbase! [&>span:first-child]:bg-onbase/25 [&>span:first-child]:text-onbase">
            <span className="inline-flex h-[1.15rem] w-[1.15rem] items-center justify-center cat:bg-gray-300 text-[0.65rem] tracking-normal cat:text-gray-700">
              3
            </span>
            <span>{tr("order.number", "លេខបញ្ជាទិញ")}</span>
          </span>
        </div>
      </div>

      <section className="border cat:border-gray-300 cat:bg-gray-100 overflow-hidden flex flex-col">
        <div className="relative overflow-hidden bg-[linear-gradient(120deg,var(--ctp-green),var(--ctp-teal))] cat:text-gray-50 [&>*]:relative [&>*]:z-[1] after:pointer-events-none after:absolute after:inset-0 after:content-[''] after:bg-[repeating-linear-gradient(135deg,rgba(255,255,255,0.09)_0_1px,transparent_1px_18px)] px-4 py-5 sm:px-6 flex items-center gap-4">
          <span className="inline-flex h-12 w-12 items-center justify-center border-2 border-current text-2xl font-extrabold leading-none shrink-0">
            ✓
          </span>
          <div className="min-w-0 flex flex-col gap-1">
            <h1 className="text-xl sm:text-2xl font-extrabold leading-tight">
              {tr("order.thanks", "អរគុណសម្រាប់ការបញ្ជាទិញ!")}
            </h1>
            <div className="text-sm opacity-90 flex items-center gap-1.5 flex-wrap">
              <span>{tr("order.number", "លេខបញ្ជាទិញ")}:</span>
              <span className="font-bold">{number}</span>
              <span aria-hidden="true">·</span>
              <span>{created}</span>
            </div>
          </div>
        </div>

        <div className="px-4 py-3 sm:px-6 border-b cat:border-gray-300 flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-[0.35rem] border cat:border-gray-300 cat:bg-gray-100 px-2 py-1 text-xs font-bold leading-[1.2] cat:text-gray-600 border-yellow/40! bg-yellow/15! cat:text-onbase!">
            {statusLabel(tr, status)}
          </span>
          <span className="text-sm cat:text-gray-500">
            {tr("order.status_now", "ស្ថានភាពបច្ចុប្បន្ន")}
          </span>
        </div>

        <div className="flex flex-col">
          {lines.map((ln, i) => (
            <div
              key={i}
              className="px-4 py-3 sm:px-6 border-b cat:border-gray-300 flex items-center gap-3 text-base"
            >
              <div className="flex-1 min-w-0 cat:text-gray-700 font-medium truncate">
                {ln.name ? String(ln.name) : ""}
              </div>
              <div className="text-sm cat:text-gray-500 whitespace-nowrap">
                × {Number(ln.quantity ?? 0)}
              </div>
              <div className="cat:text-gray-700 font-semibold whitespace-nowrap tabular-nums tracking-[-0.01em]">
                {money(Number(ln.total_line ?? 0))}
              </div>
            </div>
          ))}
        </div>

        <div className="px-4 py-4 sm:px-6 flex items-center justify-between gap-3 border-b cat:border-gray-300 cat:bg-gray-200/50">
          <span className="font-semibold cat:text-gray-700">
            {tr("checkout.total_due", "សរុបត្រូវបង់")}
          </span>
          <span className="tabular-nums tracking-[-0.01em] text-xl sm:text-2xl font-extrabold cat:text-blue">
            {money(total)}
          </span>
        </div>

        <div className="px-4 py-4 sm:px-6 grid sm:grid-cols-2 gap-3 text-sm border-b cat:border-gray-300">
          <div className="flex flex-col gap-0.5">
            <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] cat:text-gray-500">
              {tr("checkout.label_name", "ឈ្មោះ")}
            </span>
            <span className="cat:text-gray-700 font-medium">{rname}</span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] cat:text-gray-500">
              {tr("checkout.label_phone", "លេខទូរស័ព្ទ")}
            </span>
            <span className="cat:text-gray-700 font-medium">{rphone}</span>
          </div>
          <div className="flex flex-col gap-0.5 sm:col-span-2">
            <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] cat:text-gray-500">
              {tr("checkout.label_address", "អាសយដ្ឋាន")}
            </span>
            <span className="cat:text-gray-700 font-medium">{raddr}</span>
          </div>
        </div>

        <div className="px-4 py-3 sm:px-6 text-sm cat:text-gray-600 border-b cat:border-gray-300 flex items-start gap-2">
          <span className="cat:text-blue font-bold shrink-0" aria-hidden="true">
            i
          </span>
          <span>
            {tr(
              "order.contact_note",
              "យើងនឹងទាក់ទងលោកអ្នកដើម្បីបញ្ជាក់ការបញ្ជាទិញ។",
            )}
          </span>
        </div>

        <div className="px-4 py-4 sm:px-6 flex items-center justify-between gap-2 flex-wrap">
          <a href="/" className={`${BTN} ${BTN_NEUTRAL}`}>
            {tr("shop.back", "« ត្រឡប់ទៅហាង")}
          </a>
          <a href="/account" className={`${BTN} ${BTN_PRIMARY}`}>
            {tr("shop.account_link", "គណនីខ្ញុំ")}
            <span aria-hidden="true">→</span>
          </a>
        </div>
      </section>
    </div>
  );
}
