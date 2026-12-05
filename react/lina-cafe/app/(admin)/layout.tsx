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

// Admin route group: pages render their own <AdminChrome title=...> (the
// page title lives in the header, so it can't come from a layout). This
// boundary lets pages read cookies()/headers() at the top level while the
// static shell still prerenders (cacheComponents rule).
export default function AdminLayout({ children }: { children: ReactNode }) {
  return <Suspense fallback={null}>{children}</Suspense>;
}
