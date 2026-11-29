"use client";

import { useEffect } from "react";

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
  useEffect(() => {
    const w = window as unknown as {
      SidebarManager?: { init: () => void };
      iuInit?: () => void;
    };
    w.SidebarManager?.init();
    w.iuInit?.();
  });
  return null;
}
