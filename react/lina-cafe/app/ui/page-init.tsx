"use client";

import { useEffect, useRef } from "react";

// Re-runs the mount-dependent DOM controllers after every admin page
// navigation. The /js/*.c scripts load once with the document (root
// layout, webc head parity) and their listeners are document-delegated,
// so what survives a client navigation is the delegation — but work that
// wires the *current* page's elements must run again on each mount:
//   * SidebarManager.init() — active link, tooltips, state sync
//     (client navigations recreate the sidebar DOM).
//   * iuInit() — ImageUpload's [data-img-upload] wrappers are wired
//     element-level, so freshly mounted edit forms need a re-wire.
export function PageInit() {
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    const key = window.location.pathname + window.location.search;
    if (lastKey.current === key) return;
    lastKey.current = key;
    const w = window as unknown as {
      __linaHydrated?: boolean;
      SidebarManager?: { init: () => void };
      iuInit?: () => void;
      webcTelescope?: { refresh?: () => void };
      masterDetailController?: { init: () => void };
      ScrollRestorer?: { restoreCurrent?: () => void };
    };
    // Head defer scripts may arrive after this effect; they check this flag
    // and self-init once their listeners are defined (still post-hydration).
    w.__linaHydrated = true;
    w.SidebarManager?.init();
    w.iuInit?.();
    w.webcTelescope?.refresh?.();
    w.masterDetailController?.init?.();
    // Fresh RSC DOM needs the same re-arm webc gets from a full document
    // load: datalists stripped, create cards/drafts/helper pane wired.
    document.dispatchEvent(new CustomEvent("md:swapped"));
    w.ScrollRestorer?.restoreCurrent?.();
    const raf = requestAnimationFrame(() => {
      w.ScrollRestorer?.restoreCurrent?.();
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  return null;
}
