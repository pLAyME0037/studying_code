import { Suspense } from "react";
import type { ReactNode } from "react";
import { ShopHeader } from "@/app/ui/shop-header";
import { ShopFooter } from "@/app/ui/shop-footer";

// Shop/auth page shell (webc_pos render_page_shell + chrome_start/end):
// static structure prerenders as the PPR shell; header/footer stream in
// behind Suspense (cookies/translations), children get their own boundary
// so pages may read cookies/headers at the top level.
export default function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col cat:bg-gray-50">
      <Suspense
        fallback={
          <header className="sticky top-0 z-40 cat:bg-gray-100/95 backdrop-blur-[8px] border-b cat:border-gray-300">
            <div className="max-w-7xl w-full px-3 sm:px-5 py-2" />
          </header>
        }
      >
        <ShopHeader />
      </Suspense>
      <main className="max-w-7xl w-full px-3 sm:px-5 py-4 sm:py-6 flex flex-col gap-4 sm:gap-5 flex-1 self-center">
        <Suspense fallback={null}>{children}</Suspense>
      </main>
      <Suspense
        fallback={
          <footer className="border-t cat:border-gray-300 cat:bg-gray-100">
            <div className="max-w-7xl w-full px-3 sm:px-5 py-5" />
          </footer>
        }
      >
        <ShopFooter />
      </Suspense>
    </div>
  );
}
