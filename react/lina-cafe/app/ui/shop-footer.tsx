/* eslint-disable @next/next/no-html-link-for-pages */
import { getI18n } from "@/app/lib/i18n";
import { firstGlyph, shopName } from "@/app/lib/shop";

// display/shop/chrome_end.h.tt — storefront footer.
export async function ShopFooter() {
  const { tr } = await getI18n();
  const name = await shopName();
  const linkCls =
    "inline-flex items-center px-[0.55rem] py-[0.35rem] text-sm font-semibold cat:text-gray-600 no-underline cat:hover:bg-gray-300 hover:text-blue";
  return (
    <footer className="border-t cat:border-gray-300 cat:bg-gray-100">
      <div className="flex justify-center">
        <div className="max-w-7xl w-full px-3 sm:px-5 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="bg-linear-to-br from-blue to-mauve cat:text-gray-50 w-8 h-8 inline-flex items-center justify-center font-extrabold text-sm shrink-0">
              {firstGlyph(name)}
            </span>
            <div className="flex flex-col min-w-0">
              <span className="font-bold text-sm truncate">{name}</span>
              <span className="text-xs truncate cat:text-gray-500">
                {tr("shop.footer", "POS · ហាងលក់រាយ")}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-1 flex-wrap text-sm">
            <a href="/" className={linkCls}>
              {tr("shop.title_products", "ផលិតផល")}
            </a>
            <a href="/cart" className={linkCls}>
              {tr("shop.cart_link", "រទេះ")}
            </a>
            <a href="/account" className={linkCls}>
              {tr("shop.account_link", "គណនីខ្ញុំ")}
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
