import { Suspense } from "react";
import type { ReactNode } from "react";
import type { Metadata } from "next";

// Admin pages carry webc_pos's header title prefix (layout/header.h.tt:
// "Example WebC Site - PAGE_TITLE"); auth/shop shells stay bare.
export const metadata: Metadata = {
  title: {
    default: "Example WebC Site",
    template: "Example WebC Site - %s",
  },
};

// Same boundary as the (auth)/(admin)/(shop) + notes/users layouts: the
// master_child pages read cookies()/headers()/searchParams at the top
// level, so they sit behind a Suspense edge while the static shell
// prerenders (cacheComponents rule).
export default function PosLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>;
}
