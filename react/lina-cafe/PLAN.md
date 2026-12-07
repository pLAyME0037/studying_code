# lina-cafe — webc_pos → Next.js port plan

Goal: port webc_pos's logic and style to this Next.js 16 app for learning + performance
comparison. webc_pos is READ-ONLY (never written to). Source of truth for logic/style:
`~/github/webc_pos` (C server, 180 routes, 35 `.tt` templates, catppuccin Tailwind).

## Decisions (user-confirmed, 2026-11-20)

| | |
|---|---|
| scope phase 1 | storefront (`/`, `/product/[id]`, `/cart`, `/checkout`, `/order/[id]`) + auth (`/login`, `/signup`, `/logout`, `/accounts`) + `/dashboard` + `/notes` + `/users` + shop chrome/layout/sidebar |
| phase 2 (later) | POS master_child CRUD engine (~25 entities, one config-driven component) |
| phase 3 (later) | reports (LibreOffice/FODT — special), geo extras |
| data layer | real SQLite via **node:sqlite** (built into Node 26, sync, zero deps); webc_pos's `sqlite3.sql` migrations 0001-0012 + seeds copied into `app/lib/db/migrations/`, applied in order on first open |
| auth + i18n | both ported: session cookie auth (webc_sid / user_sessions) via Server Actions + cookies(); `tr(key, km)` chain (active-lang row → km default → literal) with `webc_lang` cookie |
| style | 1:1: catppuccin tokens (css/input.css) → Tailwind 4 `@theme`, class strings copied verbatim from `.tt` |
| perf intent | showcase Next.js: RSC (server components default), minimal client JS, Suspense streaming, `use cache` for static-ish data, next/image, Server Actions, PPR (cacheComponents already on) |

## Structure (user-specified)

```
app/
  ui/        # components — ported .tt markup (header, sidebar, footer, chrome, cells, forms…)
  lib/       # logic — db, migrations, auth, i18n, shop/cart/checkout queries, server actions
  <routes>   # app router pages (URLs identical to webc_pos)
public/      # static assets (js/ ported to tiny client components where needed)
```

## Perf strategy (the comparison point)

- **Server Components by default**: all pages render on server, near-zero client JS
  (only theme/sidebar toggle + product gallery + geo cascade need `'use client'`).
- **PPR / streaming**: `cacheComponents` + `partialPrefetching` already enabled. Chrome
  (sidebar/header shell) = static shell; cookie/session/data-dependent parts stream behind
  `<Suspense>` (idiomatic Next 16: `cookies()` in layout must be inside a boundary).
- **`use cache`** on read-heavy, low-churn data (translations/languages rows,
  `shopName()`) with `cacheLife`; `revalidatePath`/`refresh()` after Server Action
  writes. Catalog/session data stays request-fresh (parity with webc's per-request
  reads; checkout mutates stock).
- **Sync DB** (node:sqlite) = no async overhead in RSC; module-scope singleton connection.
- **`<img>` kept over next/image**: webc templates are the source of truth (verbatim
  class strings + JS `src` swap on the gallery); images are tiny (1×1 seeds, 512px
  uploads). See slice 5.
- **Server Actions** replace webc_pos's POST routes (`/cart/add`, `/checkout`, CRUD…),
  auth-checked inside every action (Next 16 rule).

## Next 16 facts honored (from node_modules/next/dist/docs — AGENTS.md mandate)

- middleware → `proxy.ts` (renamed from middleware in Next 16): session gate for
  `/pos|/dashboard|/reports`, pre-shell 404 for dynamic detail pages, `webc_per_page`
  write, `x-pathname`/`x-search` request headers.
- `params`/`searchParams` are Promises; `LayoutProps<'/'>`/`PageProps<'/'>` typed helpers.
- Server Functions: `'use server'` in `app/lib/actions.ts`; `refresh()` from `next/cache`.
- Cache Components model: runtime access (`cookies()`) needs `<Suspense>` or
  `use cache: private`; random/time needs `connection()` or cache.

## Slices (each verified with `npm run build` before moving on)

1. **foundation**: globals.css (catppuccin tokens from css/input.css), db layer +
   migration runner + copied sql, i18n `tr()`, session auth lib, root layout + shop
   chrome (header/sidebar/footer), theme+sidebar client toggles.
2. **storefront** ✅: `/` index (chips/filters/pagination), `/product/[id]` (gallery,
   reviews/likes), `/cart` (server-computed money), `/checkout`, `/order/[id]`
   (build green + HTTP smoke: add/update/remove, checkout txn order/stock/ledger/
   delivery rows, error `?e=` re-renders, pager/chips/search).
3. **auth pages** ✅ (build green + HTTP smoke: login ADMIN→/dashboard,
   CUSTOMER→/, err_fill/err_bad, signup fill/short/phone/taken + claim flow,
   accounts dedupe/current badge, switch, remove, logout GET+POST deletes
   switch_group + clears cookie). Errors ride `?e=` + server-action redirect;
   `/logout` = route handler; `/switch` = `switchAccount` action.
   Known deviation: anon `/accounts` redirects streamed → 200 + meta-refresh
   (same PPR tradeoff as empty-cart `/checkout`).
4. **dashboard + notes + users** ✅ (build green + HTTP smoke): manager dashboard
   (SD-MANAGER 6 KPIs, 7-day bars, attention line, recent orders; anon → pre-shell
   303 `/login?next=`, live non-ADMIN → 303 `/`), notes + users CRUD as **route
   handlers** on webc's exact paths/statuses (302, 400 missing-key/empty-first,
   409 unique "Unknown", 413 too-large, GET create/update/delete → 404, plain
   `<form action>` no $ACTION_ID), image upload → ffmpeg webp served from
   `/resource/image/upload/<name>` (fake → 400, >2MB → 413), `/api/notes`
   GET/POST/PUT/DELETE, `?fragment=1` → `#pg-frag` + nav only, `?per_page=`
   cookie write in proxy (read/clamped in page: 10/99999→500/abc→20), edit
   pages unguarded like webc. **Proxy owns pre-shell 404** for `/notes|users/<id>/edit`
   + `/product|order/<id>` (Next docs: page-level `notFound()` streams after the
   shell → status 200; webc serves real 404). Notes/users get their own
   Suspense layouts (cacheComponents prerender rule). node:sqlite gotcha fixed:
   unaliased SELECT expressions label with expression text — every computed
   column needs `AS` (webc reads positionally); dashboard day-window math uses
   ms (`DAY_MS`), webc's `now` is seconds.
   Known deviation: route-handler error pages skip webc's full shell chrome
   (status + heading match, `Cache-Control: no-store`).
5. **perf pass** ✅ (build green + lint 0 errors + smoke re-pass):
   - **`use cache` + `cacheLife('hours')`** on the two phase-1 config readers:
     i18n `loadLangs`/`loadRows(langId)` (args = cache key) and `shopName()` —
     webc re-reads these tables every request; phase 1 has no CRUD UI for them,
     so phase-2 language/settings editors must `revalidatePath`/`revalidateTag`
     or drop the directives. Catalog/dashboard/notes/users lists stay request-
     fresh (checkout decrements stock; stale numbers would break parity).
   - **node:sqlite lesson**: rows are **null-prototyped** — `"use cache"` rejects
     them ("Classes or null prototypes are not supported", `environmentName:
     Cache`). Copy into object literals inside the cached fn before returning
     (and `getI18n` re-wraps `langs`/`rows` plain before handing them out).
   - **lint clean** (0 errors): internal `<a href="/">` → `<Link>` (prefetch +
     rule), the 3 admin-chrome `<script>` → `defer` (webc loads them at end of
     body = same timing, parse no longer blocked), unused vars dropped. The 9
     `no-img-element` warnings stay on purpose (below).
   - **`next/image` NOT adopted**: webc markup is `<img>` with verbatim class
     strings, the product gallery swaps `src` from `data-full` JS, and the
     images are 1×1 seed PNGs / 512px upload webp — optimization adds risk
     without measurable win. Deviation kept + documented (lint warnings).
   - **storefront images fixed**: webc's `resource/image/*.png` copied to
     `public/resource/image/` (product pics 404'd before this slice).
   - **numbers** (PORT=3100, warm): TTFB `/` 4.5ms, `/product/[id]` 8.5ms,
     `/dashboard` 6ms, `/notes` 20ms, `/login` 6ms; static assets 600K JS
     (36K CSS), home page 85KB. webc_pos :8080 was down — head-to-head
     comparison pending (needs user OK to start webc_pos server).
   - **`connection()` in `dashboardLoad`** (fix, 2026-11-25): dev's
     blocking-prerender insight flagged `Date.now()` — the dashboard is
     request-time data, so `await connection()` opts the subtree out of
     prerendering (build was always green; the insight only fires in dev's
     on-demand shell prerender). Also: function-action forms dropped their
     own `method="POST"`/`encType` (React provides both — dev console warning
     otherwise); rendered HTML unchanged.

6. **POS master_child — geo + dictionaries CRUD** ✅ (build green, lint
   baseline 0 errors/9 img warnings, full HTTP smoke):
   - `app/lib/master-child.ts` engine: 6 configs from geo.c/pos.c (districts
     form order `dist_id,type,name_kh,name_en`), search = Khmer+English 4/4
     row parity vs direct SQL, master pager key `page` (webc master_child.c:800)
     + child `<table>_page`, write handlers verbatim webc_template.h semantics
     (required order → 400, txn + dup → 409 exact needle, 302 fallback
     `/pos_provinces|…`, GET write → 404). FK parity: both sides
     `PRAGMA foreign_keys=ON` → bad parent 500 on both (webc rolls back).
   - `app/ui/master-child.tsx` + 6 `app/pos/…/page.tsx` + 13 write route
     handlers + `/geo/villages?commune=` options endpoint (html-escaped,
     empty for missing / >32-char / unknown commune).
   - **Lazy child tabs** (perf, port-only): SSR shell = header + thead +
     empty tbody (no nav/add/count); `mdTabLoad` in ListExpandSwitcher.js
     fetches `?child=&master=&fragment=1` on first expand (pending-promise
     dedupe, cached html, add-btn fallback, `mdReveal` awaits). Fragment 404
     = proxy `fragmentChild404` (pre-shell) + component `notFound()` backstop.
   - **formOnly columns**: geo/districts/communes forms carry the id-code +
     FK select webc's forms omit (webc create/update always 400 — bug found).
   - **child add/edit FK = scoped body select** (webc posts
     `fk_column=master_id` → wrong parent — bug found; lina body wins,
     fragment shows the row under the posted parent).
   - **dictionaries create-only**: add form gated `!readOnly` (webc
     `!no_create`, only orders.c sets it), row actions/edit rows gated
     `!readOnly && !createOnly` (fixed during smoke — add form was missing).
   - proxy perm gate: PERM_RULES 23 prefixes + verbatim 403 body; cashier
     sd.staff2 = geo 200 / provinces+villages+dictionaries 403 = webc exact;
     anon GET+POST → 303 `/login?next=`.
   - smoke: master CRUD 302/409/404/400 cycle + trash `data-trash-total=""`
     + restore, child create/update/move-FK + fragments, search km/en,
     `?page=2` window (21–40 of 45), trash banner, villages/geo/dictionaries
     marker parity (rows/th/qbox/edit/add counts identical to webc).
     Test rows cleaned from `data/webc.db`.
   - webc bugs found (reported, webc untouched at `38446c6`): (a) geo CRUD
     always 400, (b) child add+edit post the wrong parent FK, (c)
     master_child.h.tt's inline debounce script is served BEFORE the
     query-row inputs → dead code (copied verbatim at the same position).
   - Known deviations: lazy tabs (child navs/add rows arrive with the
     fragment), Next-owned `<body>` (webc's body classes live on AdminChrome's
     wrapper div + `flex flex-col`), Suspense fallback sidebar shell,
     attribute order/whitespace vs the C emitter (class strings identical),
     header/body th-td mismatch on childless pages = webc-actual (copied).
   - hydration check: webc stamps nothing on `<html>`/`<body>` — no-op;
     `<html lang="km" suppressHydrationWarning>` already in layout.tsx.
   - one unreproduced anomaly: a single staff1 403 (18/18 retests + 8
     parallel green; no cache in the gate — exact cause unknown).

7. **17 POS admin views + `/pos/sale`** ✅ (build green, lint 0 errors/9 img
   warnings, full HTTP smoke):
   - **Engine extension** (`app/lib/master-child.ts`): one `flags` bitmask
     per field (kind + booleans, see the post-slice-7 refactor below) +
     `style`/`sub` composites (stack/avatar/activity) + `boxKey` stacked
     query boxes; `MdWrite` gained `insertNull`/`defaults`/`updateCols`/
     `insertSql`/`updateSql`; `MdConfig` gained `noCreate`/`noLive`; child
     writes share one route; FK/date/choice/avatar/activity cell renderers;
     id-code and numeric-choice form inputs (webc posts the label, lina
     posts the value — same stored row, see deviations).
   - **Configs**: `app/lib/md/{categories,products,variants,stocks,
     product-images,orders,order-items,payments,deliveries,shifts,
     customers,staff,org,roles,permissions,i18n,config,alerts,finance,audit,
     users}.ts`, registry merged once in `master-child.ts` (23 tables;
     `role_members` is a tab under roles, not a table key).
   - **Routes**: `/pos/{categories,products,stocks,orders,shifts,customers,
     staff,org,roles,permissions,i18n,config,alerts,finance,audit,users}`
     pages + every create/update/delete/restore handler. `variants`,
     `product_images`, `order_items`, `payments`, `deliveries`,
     `role_permissions`, `role_members`, `translations` are child-only (no
     standalone page) and load through `?child=&master=&fragment=1`.
     `proxy.ts` `PERM_RULES` covers all 17 paths, `MD_CHILDREN` all child
     tabs, and GET fragment 404s happen pre-shell.
   - **Geo cascade** (perf fix, the 45 MB page): `app/lib/geo-actions.ts` +
     `app/ui/geo-picker.tsx` replace webc's inline `data-geo` island.
     Ancestors (provinces/districts/communes) are fetched once per page via a
     server action; villages only for the commune the cashier opens; the
     edit form SSR-renders the stored village label and its 3-id chain (no
     per-row chain round-trip). `/pos/users` went **45 MB → 755 KB** (webc
     541 KB; the rest is RSC flight data).
   - **`/pos/sale`** (`app/pos/sale/{page.tsx,sale-form.tsx,actions.ts}`):
     variant-level unit list, four cascading facet filters (each facet's
     options derive from units passing the other facets), qty lines (≤64),
     live total. POST re-prices every line from the DB (`base_price +
     price_delta`, cost from products — the form only names units) and runs
     one transaction: `orders` + one `order_items` per line, pooled stock
     decrement preferring the session branch (≤16 rows/line) with a 4-dp
     `stock_ledger` row each, and a `CASH`/`COMPLETED` payment; then 303
     `/pos/orders`. Smoke: 2 × 718.00 → order 1436, item 1436, ledger −2
     (balance 21), payment 1436, number `POS-261202-…`; test rows removed
     and stock restored.
   - **Parity** (webc :8080 vs lina :3100, 16 engine pages): thead labels,
     query-box columns, tab sets and master action paths match. Remaining
     raw-HTML diffs: lina emits `№` where webc emits `&numero;` (identical
     render), and React writes `&amp;` inside users' `name="q_Type &amp;
     Gender"` where webc writes a raw `&` (parsed name identical). Orders had
     a create marker only because webc renders child add forms eagerly —
     lazy tabs, expected.
   - **Deviations kept**: numeric choice values posted instead of labels;
     lazy child tabs; child FK posted in the body (webc posts the wrong
     parent); cascade lazily fetched; webc quirks reproduced on purpose
     (`product_images` update keeps the stored file when the file part is
     empty; a category may pick itself as parent).
   - `finance`/`audit` are read-only, verified against `finance.c`/`audit.c`.

### Post-slice-7 refactor — one flags word per column/field (2026-12-03)

Both codebases now describe a column/field with a single bitmask instead of
parallel members (`type`/`nullable`/`fk_cascade`/`hidden`/`computed` in
webc_pos; `display`/`num`/`date`/`img`/`required`/`computed`/`hidden`/
`inputSelect`/`fk.cascade` in lina-cafe). The low 3 bits are the input kind
(same enum order on both sides); the higher bits are independent booleans.

| bit | webc_pos (`MD_Column.flags`) | lina-cafe (`MdField.flags`) |
|-----|------------------------------|-----------------------------|
| 0–2 | kind: TEXT/NUM/DATE/TEXTAREA/FK_SELECT/INPUT_SELECT/IMG/COMPOSITE (`TYPE_MASK 7`) | same kind enum (`MdCol.TYPE_MASK 7`) |
| 3 | `MD_COL_NULLABLE` | `MdCol.DISPLAY` |
| 4 | `MD_COL_FK_CASCADE` | `MdCol.REQUIRED` |
| 5 | `MD_COL_HIDDEN` | `MdCol.COMPUTED` |
| 6 | `MD_COL_COMPUTED` | `MdCol.HIDDEN` |
| 7 | `MD_COL_FORM_ONLY` | `MdCol.FK_CASCADE` |

- **webc_pos**: `MD_FIELD`/`MD_FK`/`MD_CHOICE`/`MD_INPUT_SELECT` take the
  whole flag word; `MD_STACK`/`MD_AVATAR`/`MD_ACTIVITY` set
  `COL_TYPE_COMPOSITE` explicitly. The engine and templates read through
  `md_col_type`/`nullable`/`fk_cascade`/`hidden`/`computed`/`form_only`,
  never the old struct members. `MD_COL_FORM_ONLY` is webc's opt-out
  counterpart to lina's opt-in `DISPLAY`: the geo master configs use it
  for the code/parent-FK inputs the table hides (`md_display_count` drives
  thead/td/colspan).
- **lina-cafe**: constants/helpers live in `app/lib/md-flags.ts` (cycle-free
  — configs must not import `master-child.ts`). `MdField` has only
  `flags?: number`; the engine/UI use `mdKind`/`mdHas`; every config carries
  an explicit kind (composite included), never inferred from `fk`/`sub`.
- **Verification (2026-12-04)**: webc `./build.sh` green; full suite green —
  126/126 HTTP, 429/429 POS, 187/187 shop, 48/48 role, 187/187 contract,
  41/41 MySQL, 6/6 HTTPS (geo/img skipped: no browser deps). Lina
  `npm run build` green, lint 0 errors/9 img warnings, all engine pages +
  `/pos/sale` return 200; thead labels and query-box columns match webc on
  every page (provinces now Code…Created, districts/communes get the geo
  form-only code + parent FK on both sides).
- **Test-gap fixes (2026-12-04)**: the 17 POS + 3 contract failures were
  real gaps, not refactor damage, and are now closed: provinces displays
  `prov_id` + `created_at`; geo create/edit forms carry the code and
  province/district FK (webc `MD_COL_FORM_ONLY`, lina form-only `DISPLAY`
  fields already did); the master Actions header and the trash-view child
  create form are gated consistently; the filter assertions count master
  rows (child rows legitimately share `data-row-id`). A first webc run after
  the refactor also exposed a dropped assignment in `md_col_load_options`'s
  growth branch (`cap = (cap == 0) ? 8 : cap * 2;`), which had corrupted the
  heap on `/pos/products`; restored. The webc sidebar's static nav array was
  also reworked into a growable list; that path dropped every continuation
  row (`group == NULL` was rejected and the buffer was re-`malloc`ed per
  insert, losing entries), so only the 10 group heads rendered and the page
  segfaulted. `nav_items_add` now `realloc`s, treats `group` as optional, and
  keeps the original `nav_au == NULL -> show all` visibility rule.
- **Sidebar i18n (2026-12-04)**: nav group/label strings now resolve through
  `tr("nav." + label)`, seeded by `0013_nav_i18n` (km + en, all 39 keys).
  Keys are namespaced so they no longer collide with page-title/empty-state
  literals (`Products`, `Provinces`, ...); both sidebars keep `"None"` as the
  fallback so a nav row added without a seed row is visible on the page.
  Lina's migration copy (`app/lib/db/migrations/0013_nav_i18n.sql`) mirrors
  the webc sqlite file byte-for-byte; MySQL history assertion is now 13.

### Post-slice-6 fixes (2026-11-28, from the user's dev console)

- **footer position**: webc emits `<footer>` INSIDE `<main>` (the
  `overflow-y-auto` scroll container — it scrolls with the content);
  the port had it after `</main>`, pinning it over the view forever.
  `AdminFooter` moved inside `main` (verified in served HTML).
- **script tags**: raw `<script defer>` inside `AdminChrome` was never
  executed by React during client navigation (console error) — the four
  webc head scripts (`sidebarSwitcher`, `PaginationSwitcher`,
  `ListExpandSwitcher`, `ImageUpload`) moved to `app/layout.tsx`'s
  `<head>` (webc loads them globally on every page; hydration of plain
  tags doesn't warn). `SidebarInit` → `PageInit`: re-runs
  `SidebarManager.init()` + `iuInit()` per admin mount (ImageUpload's
  wrappers are wired element-level and died after client navs; its
  `data-iuReady` guard keeps re-wires idempotent).
- **instant = false** on `/`, `product/[id]`, `order/[id]`, `checkout`,
  `login`, `signup`: they await `searchParams`/`params` outside
  `<Suspense>` and Next 16's dev-only instant-navigation validation
  flagged them (build unaffected either way). Blocking nav = the ~5ms
  server render, same as webc's per-request page build; static shells
  for direct visits stay in the prerender manifest. notes/users already
  sit under their layout's `<Suspense>` — no flag there.
- **hydration mismatch in AdminFooter**: the 5 social `<span class=
  "sr-only">` sat INSIDE `<svg>` (webc source does too — but webc never
  hydrates, and the HTML parser treats `span` as a breakout tag in SVG
  context, so the *parsed* webc DOM already has the span after the svg).
  React renders JSX nesting literally → mismatch. Spans moved after
  `</svg>` (sibling, still in the `<a>`): valid HTML for React and the
  served DOM is byte-identical to webc's parsed DOM.
- **hydration attribute mismatch on the active nav link**:
  `sidebarSwitcher.js` auto-ran `init()` at DOMContentLoaded, and
  `updateActiveLink()` adds the `active` class + `aria-current="page"`
  to the current link — racing React's hydration of the streamed
  `<Suspense>` sidebar (server markup has only `nav-active`, like webc's
  template). Auto-run removed (deviation noted in the file); `PageInit`'s
  useEffect now drives `init()`, guaranteed post-hydration. The collapse
  class still applies pre-paint via the root `BOOTSTRAP` script, so no
  sidebar flash. Remaining lines in the same console error
  (`data-darkreader-inline-stroke` + `--darkreader-inline-stroke` style
  on every `<svg>`) = the Dark Reader browser extension mutating the DOM
  before React loads — the error message's own "browser extension" case,
  not fixable in app code (disable/whitelist the extension for localhost).

## Verification

- `npm run build` zero errors (typecheck + prerender insights).
- `npm run dev` smoke: pages render, cart math matches webc_pos (same seeds → same
  numbers), login → dashboard works, km/en switch works.
- Style: eyeball diff vs webc_pos on :8080 (same tokens/classes).

- **Chrome/style parity (2026-12-05)**: `/pos/sale` was the only admin page
  rendering without `AdminChrome`, so webc's sidebar/header/footer were
  missing; it now wraps `SaleForm` in `<AdminChrome title="New sale">`.
  Admin titles also regain webc's `layout/header.h.tt` prefix
  (`Example WebC Site - X`) via `title.template` on the `(admin)`, `pos`,
  `users`, `notes` layouts; the two top-level `users`/`notes` pages use
  `title.absolute` because Next skips the leaf layout template there.
  Static + rendered class-token diffs against every webc `.h.tt` (sidebar,
  header/footer, master-child/child rows, pagination, shop, auth, notes,
  users, dashboard) show no remaining webc-only classes; leftovers are
  child-tab content lina loads lazily. Unknown paths now render webc's
  `serve_error` markup (`app/not-found.tsx`: `p-8` / `text-3xl font-bold`
  + `404 Not Found` title) instead of Next's default 404 page.
  `npm run build` green; lint 0 errors
  (9 existing `<img>` warnings); live titles/sidebar/footer verified.

### Head-to-head vs webc_pos (2026-11-25, both live: :8080 vs :3100)

- **Cart**: `POST /cart/add product_id=sd-prod-001 qty=3` → both 303 `/cart`,
  line 52.00 / total 156.00 / subtotal 156.00 — identical.
- **KPI parity**: lina's dashboard SQL run against **both** DBs reproduces each
  server's rendered HTML exactly (net/avg/today/low/open/pct — e.g. webc DB:
  `6529.50 $ / 2176.50 $ / 0.00 $ / 6 / 1 / -86.7%` in both SQL and page).
  Same math, **different data**: the DBs diverged — webc's live DB
  (`~/sqlite3/webc_c/db`) absorbed the test-suite runs (42 orders / 97 853.00),
  lina's snapshot has 43 / 98 009.00 (the extra 156.00 = `WEB-261121-5c850f84`).
- **TTFB** (warm, ×3): `/` webc 0.9ms vs lina 4.5ms; `/product/[id]` webc
  1.3–5.3ms vs lina 3.9–8.4ms. HTML size `/`: webc 18KB vs lina 85KB (Next
  inlines the RSC flight payload — the same strings appear twice, e.g. each KPI
  label once in DOM + once in payload).
- Login parity: both 303 `/dashboard` (webc `303 Unknown` statusText = its
  normal redirect; lina `303 See Other`).

### Review/interaction scale (2026-12-05)

`product_reviews` and `customer_interactions` were the only tables still
designed for toy volumes (per-page `COUNT(*)`/`AVG()`, unindexed thread
reads, JSON-only interaction kind). Migration `0014_review_scale`
(webc `migrations/0014_review_scale/{sqlite3,mysql,postgres}.sql`,
lina mirror `app/lib/db/migrations/0014_review_scale.sql`) fixes both:

- `product_reviews`: `root_id`/`depth` thread metadata (flattened two-level
  UI still), `flags`, `like_count`, `reply_count`, feed/rating indexes,
  one live root review per product+user (partial unique on SQLite/Postgres,
  generated key on MySQL). `products` gains
  `review_count/rating_count/rating_sum/comment_count` and
  `product_review_stars(product_id, rating, count)` so the product page is
  O(1); SQLite triggers keep counters exact through soft-delete cascades,
  C/TS writers apply the same deltas on MySQL/Postgres.
- `customer_interactions`: `interaction_type TEXT` -> `kind INTEGER`
  (`interaction_kind_dicts`, still a FK select in POS), `flags`, and
  `customer_interaction_kinds(interaction_id, kind)` edge rows for future
  multi-kind tagging. `raw_payload` remains the JSON event log. SQLite
  triggers mirror each write into the edge table; the MySQL/Postgres POS
  writer inserts/updates the edge row explicitly.
- `db.ts` migration apply now uses `BEGIN IMMEDIATE` and re-reads history
  under the lock: `next build` workers race to open the DB, and a DDL
  rebuild must be applied exactly once.

Verification: webc full suite green (HTTP 126/0, POS 430/0, shop 183/0,
role 48/0, contract 187/0, MySQL 41/0, HTTPS 6/0). Lina `npm run build`
green; lint 0 errors / 9 img warnings. Shop tests now assert the review
root uniqueness 409 and counter-backed star/avg rendering.

### Activity + blame protocol (2026-12-07)

Migration `0015_activity_blame` (webc
`migrations/0015_activity_blame/{sqlite3,mysql,postgres}.sql`, lina mirror
`app/lib/db/migrations/0015_activity_blame.sql`) turns the two activity
tables into trackers:

- `audit_logs` gains `actor_role`, `ip`, `user_agent`, `request_path`,
  `reason`, `severity` (INFO/WARN/CRITICAL) and `source`
  (POS/STORE/AUTH/APP), plus tracker indexes. Every admin mutation (generic
  POS CRUD, sale/payment, stock/import/shop admin, notes API, auth
  login/signup/logout/switch) writes one row inside the same transaction,
  so a failed audit write rolls the mutation back. Auth events stay inside
  the `action` CHECK by logging `sessions` rows (login=INSERT,
  logout=DELETE, switch=UPDATE).
- `customer_interactions` gains `visitor_id` (long-lived `webc_vid` device
  cookie minted by `proxy.ts`, anonymous included) and `source`. The
  storefront logs VIEW/CART_TOUCH/PURCHASE/REVIEW/LIKE for every visitor;
  SQLite's 0014 triggers still mirror kind into the edge table.
- `/pos/audit` mirrors webc's upgraded page: actor/role/action/table/
  record/severity/source/IP/path/reason/before-after diff/timestamp, with
  per-column `?q_<col>` filters, severity badges and red/green diffs.
- The Activity child tabs on `/pos/customers` and `/pos/users` show
  `Visitor`, `Source` and `Flags`, so anonymous storefront rows are
  readable from the POS UI.

Verification: webc full suite green (HTTP 126/0, POS 434/0, shop 187/0,
role 48/0, contract 187/0, MySQL 41/0 with 15 history rows, HTTPS 6/0).
Lina `npm run build` green; smoke test shows the 14-column audit page and
anonymous VIEW rows carrying `visitor_id`.

## Out of scope (phase 1)

Reports beyond the 17 admin views, `/version`, `/people`, `/lang` full page,
mysql/postgres drivers (sqlite only), HTTPS/fork/process model (Next owns the server).
