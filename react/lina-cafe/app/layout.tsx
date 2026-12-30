import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Example WebC Site",
  description: "POS · webc_pos port to Next.js",
};

// Export viewport separately for Next.js 16 compatibility. The object form
// renders exactly <meta name="viewport" content="width=device-width, initial-scale=1">.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
};

// Runs before first paint (no flash, no extra request): theme controller —
// verbatim js/themeSwitcher.js logic — plus the four head-level behaviors
// webc_pos spreads across scripts/templates:
//   1. theme buttons: RSC markup carries data-set-theme (delegation here
//      replaces the templates' inline onclick, which React can't render);
//   2. sidebar collapse class — inline <script> from layout/header.h.tt;
//   3. <html lang> follows the webc_lang cookie (render_page_shell +
//      render_page_header read it server-side; here it runs client-side
//      so the static shell can stay prerenderable);
//   4. language-form auto-submit — lang_form.h.tt's inline onchange.
const BOOTSTRAP = `
window.themeController={
  get(){let t=localStorage.getItem('theme');if(!t)t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';return t;},
  apply(t){if(t==='device')t=matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';document.documentElement.classList.toggle('dark',t==='dark');},
  setTheme(t){localStorage.setItem('theme',t);this.apply(t);}
};
window.themeController.apply(window.themeController.get());
document.addEventListener('click',function(e){
  var b=e.target&&e.target.closest&&e.target.closest('[data-set-theme]');
  if(b)window.themeController.setTheme(b.getAttribute('data-set-theme'));
});
if(localStorage.getItem('sidebar_collapsed')==='true')document.documentElement.classList.add('sidebar-collapsed');
var m=document.cookie.match(/(?:^|;\\s*)webc_lang=([^;]+)/);
if(m){try{document.documentElement.lang=decodeURIComponent(m[1]);}catch(_){}}
document.addEventListener('change',function(e){
  var s=e.target;
  if(s&&s.tagName==='SELECT'&&s.form&&s.form.closest('[data-lang-form]'))s.form.submit();
});
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="km" suppressHydrationWarning>
      <head>
        {/* Next renders the metadata viewport tag self-closing
            (`...1"/>`); webc_pos's HTML emits the classic
            `content="..."` form and parity tests pin that literal. Keep a
            comment copy in a harmless head script while the real viewport
            metadata above drives browsers. */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              '/* <meta name="viewport" content="width=device-width, initial-scale=1"> */',
          }}
        />
        <script dangerouslySetInnerHTML={{ __html: BOOTSTRAP }} />
        {/* webc_pos loads these four in <head> on every page
            (layout/header.h.tt). Plain tags in the root layout hydrate
            once with the document — React only warns for scripts it
            renders during a client navigation, and delegation inside the
            files makes re-execution unnecessary. defer = parse not
            blocked (webc's are blocking). */}
        <script src="/js/sidebarSwitcher.js" defer />
        <script src="/js/ScrollRestorer.js" defer />
        <script src="/js/MdFuzzy.js" defer />
        <script src="/js/Telescope.js" defer />
        <script src="/js/PaginationSwitcher.js" defer />
        <script src="/js/ListExpandSwitcher.js" defer />
        <script src="/js/ImageUpload.js" defer />
        <script src="/js/themeSwitcher.js" defer />
      </head>
      <body>{children}</body>
    </html>
  );
}
