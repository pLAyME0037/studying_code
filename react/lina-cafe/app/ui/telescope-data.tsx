import { getSessionUser, hasPerm } from "@/app/lib/auth";
import { getI18n } from "@/app/lib/i18n";
import { currentPath } from "@/app/lib/request";
import { devMode } from "@/app/lib/dev";
import { REPORTS } from "@/app/lib/reports";
import { NAV_ITEMS, NAV_PERMS } from "./sidebar";

// src/layout/header.c tel_render_data + tel_routes — route index filtered
// strictly server-side by session, staff role, permissions, dev gate and
// report registry; js/Telescope.js consumes it from #telescope-data.
type TelRoute = { path: string; title: string; group: string; perm: string };

// Public demo routes at the tail of NAV_ITEMS (TEL_PUBLIC in header.c).
const PUBLIC_DEMO_PATHS = new Set([
  "/users",
  "/notes",
  "/people",
  "/version",
  "/api/notes",
]);

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}

export async function TelescopeData() {
  const user = await getSessionUser();
  const { tr } = await getI18n();
  const full = await currentPath();
  const pathname = full.split("?", 1)[0];
  const isDev = devMode();
  const signedIn = user !== null;
  const isAdmin = user !== null && user.user_type === "ADMIN";
  const routes: TelRoute[] = [];

  for (let i = 0; i < NAV_ITEMS.length; ++i) {
    const item = NAV_ITEMS[i];
    if (item.devOnly && !isDev) continue;
    const isPublicDemo = PUBLIC_DEMO_PATHS.has(item.path);
    const perm = NAV_PERMS[i];
    if (!isPublicDemo) {
      if (!isAdmin) continue;
      if (perm !== null && !hasPerm(user, perm)) continue;
    }
    routes.push({
      path: item.path,
      title: tr("nav." + item.label, item.label),
      group: item.group === null ? "" : tr("nav." + item.group, item.group),
      perm: isPublicDemo ? "" : (perm ?? ""),
    });
  }

  if (signedIn) {
    routes.push(
      {
        path: "/accounts",
        title: tr("nav.Accounts", "Accounts"),
        group: tr("nav.Account", "Account"),
        perm: "",
      },
      {
        path: "/account",
        title: tr("nav.My Account", "My Account"),
        group: tr("nav.Account", "Account"),
        perm: "",
      },
    );
  }

  routes.push(
    {
      path: "/",
      title: tr("nav.Storefront", "Storefront"),
      group: tr("nav.Store", "Store"),
      perm: "",
    },
    {
      path: "/cart",
      title: tr("nav.Cart", "Cart"),
      group: tr("nav.Store", "Store"),
      perm: "",
    },
  );

  if (isAdmin && hasPerm(user, "SD.REPORT.VIEW")) {
    for (const rep of REPORTS) {
      routes.push({
        path: `/reports/${rep.id}.html`,
        title: tr("report." + rep.id + ".title", rep.title),
        group: tr("nav.Reports", "Reports"),
        perm: "SD.REPORT.VIEW",
      });
    }
  }

  const data = {
    user: signedIn ? user.id : "",
    current: pathname,
    routes,
  };

  return (
    <script
      type="application/json"
      id="telescope-data"
      dangerouslySetInnerHTML={{ __html: safeJson(data) }}
    />
  );
}
