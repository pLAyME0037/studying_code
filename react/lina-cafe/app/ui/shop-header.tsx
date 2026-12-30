/* eslint-disable @next/next/no-html-link-for-pages */
import { cookies } from "next/headers";
import { getSessionUser } from "@/app/lib/auth";
import { cartEntryCount, CART_COOKIE } from "@/app/lib/cart";
import { getI18n } from "@/app/lib/i18n";
import { firstGlyph, shopName } from "@/app/lib/shop";
import { currentPath } from "@/app/lib/request";
import { LangForm } from "./lang-form";

// display/shop/chrome_start.h.tt — storefront header. Session, cart count,
// translations and the language form are runtime-dependent, so this async
// component streams behind the layout's <Suspense>.
const BTN_BASE =
  "inline-flex items-center justify-center gap-[0.45rem] border font-semibold leading-[1.25] text-center no-underline whitespace-nowrap cursor-pointer transition-[filter,background-color,border-color,color,transform] duration-150 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-45 motion-reduce:transition-none motion-reduce:active:translate-y-0";
const BTN_SM = "px-[0.65rem]! py-[0.42rem]! text-[0.8125rem]!";
const BTN_PRIMARY = `border-blue bg-blue px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-50 hover:brightness-[0.92]`;
const BTN_NEUTRAL = `cat:border-gray-300 cat:bg-gray-100 px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-700 hover:border-blue hover:text-blue`;
const BTN_GHOST = `border-transparent bg-transparent px-[0.9rem] py-[0.625rem] text-[0.9375rem] cat:text-gray-600 cat:hover:bg-gray-300 cat:hover:text-gray-700`;
const BTN_BLUE = `border-blue/35 bg-blue/10 px-[0.9rem] py-[0.625rem] text-[0.9375rem] text-blue hover:bg-blue/20`;
const BTN_MOBILE =
  "flex cursor-pointer items-center justify-between gap-2 border-0 bg-transparent px-3 py-[0.65rem] text-left text-[0.9375rem] font-semibold leading-[1.25] cat:text-gray-700 no-underline cat:hover:bg-gray-300 hover:text-blue";
const THEME_BTN =
  "inline-flex h-[1.65rem] w-[1.65rem] cursor-pointer items-center justify-center border cat:border-gray-300 cat:bg-gray-100 text-[0.8rem] leading-none cat:text-gray-600 transition-[border-color,color,background-color] duration-150 hover:border-blue cat:hover:bg-gray-50 hover:text-blue";

export async function ShopHeader() {
  const user = await getSessionUser();
  const { tr } = await getI18n();
  const jar = await cookies();
  const count = cartEntryCount(jar.get(CART_COOKIE)?.value);
  const name = await shopName();
  const back = await currentPath();

  const isAdmin = user !== null && user.user_type === "ADMIN";
  const displayName = user ? user.name || user.id : "";

  const themeBtn = (mode: "light" | "dark" | "device", label: string, glyph: string) => (
    <button
      type="button"
      data-set-theme={mode}
      title={label}
      aria-label={label}
      className={`${THEME_BTN} cat:bg-gray-100 cat:border-gray-300 cat:text-gray-600 cat:hover:border-blue cat:hover:bg-gray-50`}
    >
      {glyph}
    </button>
  );

  return (
    <>
      <div className="h-[3px] bg-[linear-gradient(90deg,var(--ctp-blue),var(--ctp-mauve)_55%,var(--ctp-peach))]"></div>
      <header className="sticky top-0 z-40 cat:bg-gray-100/95 backdrop-blur-[8px] border-b cat:border-gray-300">
        <div className="flex justify-center">
          <div className="max-w-7xl w-full px-3 sm:px-5">
            <div className="flex items-center justify-between gap-2 border-b cat:border-gray-300 py-1.5">
              <span className="text-[0.6875rem] font-bold uppercase tracking-[0.14em] truncate cat:text-gray-500">
                {tr("shop.footer", "POS · ហាងលក់រាយ")}
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <div className="flex items-center gap-0.5" data-theme-switch>
                  {themeBtn("light", tr("shop.theme_light", "ស្រាល"), "☀")}
                  {themeBtn("dark", tr("shop.theme_dark", "ងងឹត"), "☾")}
                  {themeBtn("device", tr("shop.theme_auto", "ស្វ័យប្រវត្តិ"), "◐")}
                </div>
                <LangForm back={back} />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 py-2.5">
              <a href="/" className="flex items-center gap-2 shrink-0 min-w-0">
                <span className="bg-linear-to-br from-blue to-mauve cat:text-gray-50 w-9 h-9 inline-flex items-center justify-center font-extrabold text-lg shrink-0">
                  {firstGlyph(name)}
                </span>
                <span className="flex flex-col min-w-0">
                  <span className="font-extrabold text-lg leading-none tracking-tight truncate max-w-[8.5rem] sm:max-w-[18rem]">
                    {name}
                  </span>
                  <span className="text-[10px] font-bold tracking-widest uppercase cat:text-gray-500 hidden sm:block">
                    {tr("shop.title_products", "ផលិតផល")}
                  </span>
                </span>
              </a>

              <form
                method="GET"
                action="/"
                className="order-last w-full md:order-none md:w-auto md:flex-1 min-w-0 flex items-stretch"
              >
                <span
                  className="border cat:border-gray-300 border-r-0 cat:bg-gray-200 px-[0.65rem] cat:text-gray-500 inline-flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <svg
                    width="17"
                    height="17"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="square"
                    aria-hidden="true"
                  >
                    <circle cx="11" cy="11" r="7" />
                    <path d="M20 20l-4-4" />
                  </svg>
                </span>
                <input
                  name="q"
                  placeholder={tr("shop.search.placeholder", "ស្វែងរកផលិតផល...")}
                  className="border cat:border-gray-300 cat:bg-gray-50 px-3 py-[0.625rem] text-base leading-[1.35] cat:text-gray-700 transition-[border-color,box-shadow] duration-150 cat:placeholder:text-gray-500 focus:border-blue focus:outline-none focus:ring-1 focus:ring-blue focus:ring-inset flex-1 min-w-0 border-x-0! py-2!"
                />
                <button
                  className={`${BTN_BASE} ${BTN_PRIMARY} ${BTN_SM}`}
                >
                  {tr("shop.search.button", "ស្វែងរក")}
                </button>
              </form>

              <div className="flex items-center gap-1.5 flex-1 justify-end md:flex-none">
                <a
                  href="/cart"
                  className={`${BTN_BASE} ${BTN_NEUTRAL} ${BTN_SM}`}
                >
                  <svg
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="square"
                    strokeLinejoin="miter"
                    aria-hidden="true"
                  >
                    <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
                    <path d="M3 6h18" />
                    <path d="M16 10a4 4 0 0 1-8 0" />
                  </svg>
                  <span>{tr("shop.cart_link", "រទេះ")}</span>
                  <span className="inline-flex h-5 min-w-5 items-center justify-center bg-blue px-[0.3rem] text-[0.6875rem] font-extrabold leading-none cat:text-gray-50">
                    {count}
                  </span>
                </a>

                <div className="hidden md:flex items-center gap-1.5">
                  {user !== null ? (
                    <>
                      <span className="hidden lg:flex items-center gap-1.5 text-sm font-semibold max-w-[10rem] truncate">
                        <span className="inline-flex shrink-0 items-center justify-center border border-blue/30 bg-blue/10 font-bold text-blue w-7 h-7 text-xs">
                          {firstGlyph(displayName)}
                        </span>
                        <span className="truncate">{displayName}</span>
                      </span>
                      <a href="/account" className={`${BTN_BASE} ${BTN_BLUE} ${BTN_SM}`}>
                        {tr("shop.account_link", "គណនីខ្ញុំ")}
                      </a>
                      <a href="/accounts" className={`${BTN_BASE} ${BTN_GHOST} ${BTN_SM}`}>
                        {tr("shop.accounts_link", "គណនី")}
                      </a>
                      {isAdmin && (
                        <a href="/dashboard" className={`${BTN_BASE} ${BTN_GHOST} ${BTN_SM}`}>
                          {tr("shop.admin_link", "ផ្ទៃគ្រប់គ្រង")}
                        </a>
                      )}
                      <a href="/logout" className={`${BTN_BASE} ${BTN_NEUTRAL} ${BTN_SM}`}>
                        {tr("shop.logout_link", "ចេញ")}
                      </a>
                    </>
                  ) : (
                    <>
                      <a href="/dashboard" className={`${BTN_BASE} ${BTN_GHOST} ${BTN_SM}`}>
                        {tr("shop.admin_link", "ផ្ទៃគ្រប់គ្រង")}
                      </a>
                      <a href="/login" className={`${BTN_BASE} ${BTN_NEUTRAL} ${BTN_SM}`}>
                        {tr("shop.signin_link", "ចូល")}
                      </a>
                      <a href="/signup" className={`${BTN_BASE} ${BTN_PRIMARY} ${BTN_SM}`}>
                        {tr("shop.signup_link", "ចុះឈ្មោះ")}
                      </a>
                    </>
                  )}
                </div>

                <details className="relative md:hidden">
                  <summary
                    className={`${BTN_BASE} ${BTN_NEUTRAL} ${BTN_SM} list-none [&::-webkit-details-marker]:hidden`}
                    aria-label="Menu"
                  >
                    <svg
                      width="18"
                      height="18"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="square"
                      aria-hidden="true"
                    >
                      <path d="M4 6h16M4 12h16M4 18h16" />
                    </svg>
                  </summary>
                  <div className="absolute right-0 top-full z-[60] flex w-[14.5rem] flex-col gap-[0.125rem] border cat:border-gray-300 cat:bg-gray-100 p-[0.35rem] shadow-[0_18px_36px_rgba(0,0,0,0.18)]">
                    {user !== null ? (
                      <>
                        <div className="flex items-center gap-2 px-2.5 py-2 border-b cat:border-gray-300">
                          <span className="inline-flex shrink-0 items-center justify-center border border-blue/30 bg-blue/10 font-bold text-blue w-8 h-8 text-sm">
                            {firstGlyph(displayName)}
                          </span>
                          <span className="text-sm font-semibold truncate">
                            {displayName}
                          </span>
                        </div>
                        <a href="/account" className={BTN_MOBILE}>
                          {tr("shop.account_link", "គណនីខ្ញុំ")}
                          <span aria-hidden="true">→</span>
                        </a>
                        <a href="/accounts" className={BTN_MOBILE}>
                          {tr("shop.accounts_link", "គណនី")}
                        </a>
                        {isAdmin && (
                          <a href="/dashboard" className={BTN_MOBILE}>
                            {tr("shop.admin_link", "ផ្ទៃគ្រប់គ្រង")}
                          </a>
                        )}
                        <div className="h-px cat:bg-gray-300"></div>
                        <a href="/logout" className={`${BTN_MOBILE} text-red!`}>
                          {tr("shop.logout_link", "ចេញ")}
                        </a>
                      </>
                    ) : (
                      <>
                        <a href="/login" className={`${BTN_MOBILE} font-bold! text-blue!`}>
                          {tr("shop.signin_link", "ចូល")}
                          <span aria-hidden="true">→</span>
                        </a>
                        <a href="/signup" className={`${BTN_MOBILE} font-bold! text-blue!`}>
                          {tr("shop.signup_link", "ចុះឈ្មោះ")}
                          <span aria-hidden="true">→</span>
                        </a>
                        <div className="h-px cat:bg-gray-300"></div>
                        <a href="/dashboard" className={BTN_MOBILE}>
                          {tr("shop.admin_link", "ផ្ទៃគ្រប់គ្រង")}
                        </a>
                      </>
                    )}
                  </div>
                </details>
              </div>
            </div>
          </div>
        </div>
      </header>
    </>
  );
}
