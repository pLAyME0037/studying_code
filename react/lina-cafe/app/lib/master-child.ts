// Master-child engine: port of webc_pos src/layout/master_child.c (data
// loading + search/where), the six page configs (src/pos/geo.c +
// src/pos/pos.c dictionaries) and the SERVE_* write macros
// (src/core/webc_template.h) shared by the geo4 + dictionaries routes.
//
// Slice-6 deviations from webc (user-approved, recorded in PLAN.md):
//   * forms gain the id-code + FK fields webc's write handlers require but
//     its display-column forms never rendered (webc geo4 create/update
//     always answers 400 — see PLAN.md "webc bugs found");
//   * child add/edit rows post their FK as a body field from a select
//     scoped to the master row (webc posts fk=<master id> in the query —
//     the wrong parent on every subquery tab);
//   * child tabs load lazily (?child=<table>&master=<id>&fragment=1) —
//     webc eagerly renders every child window for every master row.
import type { NextRequest } from "next/server";
import { db, queryAll, queryOne } from "./db";
import { MD_ALERTS } from "./md/alerts";
import { MD_CATEGORIES } from "./md/categories";
import { MD_CONFIG } from "./md/config";
import { MD_CUSTOMERS } from "./md/customers";
import { MD_DELIVERIES } from "./md/deliveries";
import { MD_I18N, MD_TRANSLATIONS } from "./md/i18n";
import { MD_ORDER_ITEMS } from "./md/order-items";
import { MD_ORDERS } from "./md/orders";
import { MD_ORG } from "./md/org";
import { MD_PAYMENTS } from "./md/payments";
import { MD_PERMISSIONS } from "./md/permissions";
import { MD_PRODUCT_IMAGES } from "./md/product-images";
import { MD_PRODUCTS } from "./md/products";
import { MD_ROLE_MEMBERS, MD_ROLE_PERMISSIONS, MD_ROLES } from "./md/roles";
import { MD_REPORTS } from "./md/reports";
import { MD_SHIFTS } from "./md/shifts";
import { MD_STAFF } from "./md/staff";
import { MD_STOCKS } from "./md/stocks";
import { MD_CUSTOMER_INTERACTIONS, MD_USER_ROLES, MD_USERS } from "./md/users";
import { MD_VARIANTS } from "./md/variants";

export {
  MD_ALERTS,
  MD_REPORTS,
  MD_CATEGORIES,
  MD_CONFIG,
  MD_CUSTOMER_INTERACTIONS,
  MD_CUSTOMERS,
  MD_DELIVERIES,
  MD_I18N,
  MD_ORDER_ITEMS,
  MD_ORDERS,
  MD_ORG,
  MD_PAYMENTS,
  MD_PERMISSIONS,
  MD_PRODUCT_IMAGES,
  MD_PRODUCTS,
  MD_ROLE_MEMBERS,
  MD_ROLE_PERMISSIONS,
  MD_ROLES,
  MD_SHIFTS,
  MD_STAFF,
  MD_STOCKS,
  MD_TRANSLATIONS,
  MD_USER_ROLES,
  MD_USERS,
  MD_VARIANTS,
};
import {
  dbRun,
  errorPage,
  formText,
  idValid,
  isUniqueMsg,
  redirect302,
  uniquePage,
} from "./crud";
import { MdCol, mdHas, mdKind } from "./md-flags";
import {
  auditActor,
  auditLastInsertId,
  auditLog,
  auditRequestFromNext,
  auditSnapshot,
} from "./audit";
import {
  type PageInfo,
  type Query,
  firstOf,
  pageInfoFinish,
  pageInfoParse,
  pageInfoParseSession,
} from "./paging";

// ---- config types -------------------------------------------------------

// One form input. `flags` is the shared bitmask (app/lib/md-flags.ts):
// MD kind in the low 3 bits, booleans above. `display` (MdCol.DISPLAY)
// columns render in the thead, the query filter row and the data cells;
// fields without it are form-only (the id-code + FK columns webc's write
// handlers require).
//
// Composite columns (webc MD_STACK / MD_AVATAR / MD_ACTIVITY): a field
// with `sub` renders ONE thead <th> (its label), one stacked data cell
// and ONE query box — the sub fields carry the SQL columns (SELECT
// flattens them, exactly like build_column_list). Composite name = the
// label (webc leaves name NULL → the q-box key falls back to label).
// A literal choice: a bare string stores/sends itself; an object lets the
// select show a label while the form posts the stored value (webc's
// MD_CHOICE posts its label, but integer enum columns are stored numeric
// here — see PLAN.md).
export type MdChoice = string | { value: string; label: string };

export type MdField = {
  name: string;
  label: string;
  flags?: number; // MdCol.* bits (kind + booleans); absent = TEXT
  sql?: string; // read_sql expression — SELECT `(<sql>) AS <name>`,
  // raw expression in WHERE/CAST search (webc md_col_sql)
  choices?: MdChoice[]; // MD_CHOICE — <select> over literal values
  style?: "stack" | "avatar" | "activity" | "badge" | "diff"; // composite cell renderer
  sub?: MdField[]; // composite sub columns (stacked cell + form inputs)
  boxKey?: string; // query-row key when it differs from name (webc
  // composites are name-NULL and key their box on the label)
  fk?: {
    optionsSql: string; // ?-bound (or parameterless) id, label pairs
    table: string; // label fallback lookup: SELECT <labelCol> FROM table
    labelCol: string;
  };
};

// All leaf fields in (sub) order, deduped by name — the SELECT list and
// the row-data map (composites contribute their sub columns flattened).
export function mdLeafFields(fields: MdField[]): MdField[] {
  const out: MdField[] = [];
  const seen = new Set<string>();
  for (const f of fields) {
    if (f.sub && f.sub.length > 0) {
      for (const s of mdLeafFields(f.sub)) {
        if (!seen.has(s.name)) {
          seen.add(s.name);
          out.push(s);
        }
      }
    } else if (!seen.has(f.name)) {
      seen.add(f.name);
      out.push(f);
    }
  }
  return out;
}

export type MdChild = {
  table: string;
  title: string;
  fkColumn: string; // child column pointing at the master
  fkLabel: string; // label of our scoped FK select (aria-label)
  // webc md_child_where's fk_subquery with %s -> ? (master id binds as a
  // parameter); NULL = direct "<fk> = ?" match.
  fkCondition: string | null;
  crudPath: string;
  columns: MdField[]; // child display columns (thead + cells)
  softDelete: boolean; // MD_ChildTab.soft_delete — 0 for all three geo
  // children, so the tab never filters on deleted_at (md_child_where).
  // Append-only children (stock_ledger) expose no edit/delete controls
  // (webc MD_ChildTab.no_delete).
  noDelete?: boolean;
  // Form-only id-code column (dist_id/comm_id): webc's child add/edit rows
  // render the display columns only, so its writes 400 — the port adds it.
  codeField: MdField | null;
  // Scoped parent options for our add/edit-row FK select (fixes webc's
  // wrong-parent query fk). Always bound with the master id.
  fkOptionsSql: string;
  fkTable: string;
  fkLabelCol: string;
  // View-local write shape when the child table is also a master elsewhere
  // with a different body/query split (roles' /pos/role_members view of
  // user_roles). Falls back to the registry entry for the table.
  write?: MdWrite;
};

export type MdWrite = {
  singular: string; // 409 reason token: "A <singular> with the same ..."
  fallback: string; // redirect target when ?redirect= is missing/unsafe
  required: string[]; // body keys, ordered (missing key or empty [0] -> 400)
  optional: string[]; // body -> query -> "" (bound only if the SQL lists them)
  cols: string[]; // INSERT / UPDATE bind order (webc's SQL order)
  numKeys: string[]; // INSERT only: "" -> 0 (webc pos_util.h sql_num)
  // INSERT only: "" -> NULL (webc sql_fgsv; e.g. shifts closing_cash).
  insertNull?: string[];
  // INSERT only: "" -> literal (webc's insert-time default, e.g. a shift
  // status of "" stores "OPEN"; an UPDATE keeps the stored value).
  defaults?: Record<string, string>;
  // UPDATE SET list when it differs from the INSERT cols (orders never
  // rewrites shift_id / delivery_fee / order_metadata).
  updateCols?: string[];
  // Full SQL overrides for routes whose INSERT/UPDATE carries its own
  // expressions (NULLIF/CASE/COALESCE). Binds follow `cols` order, then
  // the id for updates — exactly the values SERVE_* passes.
  insertSql?: string;
  updateSql?: string;
  softDelete: boolean; // /delete + /restore routes exist
};

export type MdConfig = {
  table: string;
  title: string;
  path: string; // md_path — the list URL (no query)
  crudPath: string; // write-route prefix
  fields: MdField[]; // FORM order (webc fields[] + optional FK, write order)
  softDelete: boolean;
  readOnly: boolean; // no actions, no create form (villages, geo)
  createOnly: boolean; // create form + rows, no row actions (dictionaries)
  noCreate?: boolean; // no add form despite having writes (orders)
  noLive?: boolean; // trash view only — the Live link is hidden (orders)
  children: MdChild[];
  write: MdWrite | null; // null = GET-only page (webc registers no POSTs)
};

// A loaded master/child row: id + every selected column by name. webc
// keeps parallel values/disp arrays; all six configs have plain text
// columns (no DATE/FK display), so disp == values and one map suffices.
export type MdRow = { id: string; data: Record<string, string> };

export type MdSearchTerm = {
  col: string | null; // scoped column; null = every display column
  tokens: string[]; // each bound as "%token%"
};

// ---- configs ------------------------------------------------------------

// src/pos/geo.c md_provinces_columns + serve_pos_provinces children
// (districts direct; communes/villages via subquery). formFields follows
// geo.c's prov_fields[] write order; the FK options are our scoped-select
// fix (webc posts province_id/district_id in the query string instead).
export const MD_PROVINCES: MdConfig = {
  table: "provinces",
  title: "Provinces",
  path: "/pos/provinces",
  crudPath: "/pos/provinces",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    { name: "prov_id", label: "Code", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "name_kh", label: "Khmer Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "name_en", label: "English Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "created_at", label: "Created", flags: MdCol.DATE | MdCol.DISPLAY | MdCol.COMPUTED },
  ],
  children: [
    {
      table: "districts",
      title: "Districts",
      fkColumn: "province_id",
      fkLabel: "Province",
      fkCondition: null,
      crudPath: "/pos/districts",
      softDelete: false,
      codeField: { name: "dist_id", label: "Code", flags: MdCol.TEXT | MdCol.REQUIRED },
      columns: [
        { name: "type", label: "Type", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
        { name: "name_kh", label: "Khmer Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
        { name: "name_en", label: "English Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
      ],
      fkOptionsSql: "SELECT id, name_kh FROM provinces WHERE id = ?;",
      fkTable: "provinces",
      fkLabelCol: "name_kh",
    },
    {
      table: "communes",
      title: "Communes",
      fkColumn: "district_id",
      fkLabel: "District",
      // webc geo.c fk_subquery: district_id IN (SELECT id FROM districts
      // WHERE province_id = '%s')
      fkCondition: "district_id IN (SELECT id FROM districts WHERE province_id = ?)",
      crudPath: "/pos/communes",
      softDelete: false,
      codeField: { name: "comm_id", label: "Code", flags: MdCol.TEXT | MdCol.REQUIRED },
      columns: [
        { name: "name_kh", label: "Khmer Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
        { name: "name_en", label: "English Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
      ],
      fkOptionsSql:
        "SELECT id, name_kh FROM districts WHERE province_id = ? ORDER BY name_kh ASC;",
      fkTable: "districts",
      fkLabelCol: "name_kh",
    },
    {
      table: "villages",
      title: "Villages",
      fkColumn: "commune_id",
      fkLabel: "Commune",
      // webc geo.c: commune_id IN (SELECT c.id FROM communes c JOIN
      // districts d ON c.district_id = d.id WHERE d.province_id = '%s')
      fkCondition:
        "commune_id IN (SELECT c.id FROM communes c " +
        "JOIN districts d ON c.district_id = d.id WHERE d.province_id = ?)",
      crudPath: "/pos/villages",
      softDelete: false,
      // GET-only child (no /pos/villages write routes): no code input, no
      // FK select — mdChildWrite() is null and the tab stays display-only.
      codeField: null,
      columns: [
        { name: "name_kh", label: "Khmer Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
        { name: "name_en", label: "English Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
      ],
      fkOptionsSql:
        "SELECT c.id, c.name_kh FROM communes c " +
        "JOIN districts d ON c.district_id = d.id " +
        "WHERE d.province_id = ? ORDER BY c.name_kh ASC;",
      fkTable: "communes",
      fkLabelCol: "name_kh",
    },
  ],
  // geo.c prov_fields[] = { prov_id, name_kh, name_en } (+ created_at as
  // an ignored OPT — never bound, so it is not extracted here).
  write: {
    singular: "province",
    fallback: "/pos_provinces",
    required: ["prov_id", "name_kh", "name_en"],
    optional: [],
    cols: ["prov_id", "name_kh", "name_en"],
    numKeys: [],
    softDelete: true,
  },
};

// geo.c md_districts_columns + dist_fields[] { dist_id, name_kh, name_en,
// type } + opt { province_id } — the FK select is our form-only fix.
export const MD_DISTRICTS: MdConfig = {
  table: "districts",
  title: "Districts",
  path: "/pos/districts",
  crudPath: "/pos/districts",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  // Form order: the id-code leads the form; the display fields keep webc's
  // md_districts_columns order (type, name_kh, name_en) so the thead and
  // the query row come out webc-identical (mdDisplayCols filters on
  // `display`, preserving relative order).
  fields: [
    { name: "dist_id", label: "Code", flags: MdCol.TEXT | MdCol.REQUIRED },
    { name: "type", label: "Type", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "name_kh", label: "Khmer Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "name_en", label: "English Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    {
      name: "province_id",
      label: "Province", flags: MdCol.FK_SELECT | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, name_kh FROM provinces WHERE deleted_at IS NULL ORDER BY name_kh ASC;",
        table: "provinces",
        labelCol: "name_kh",
      },
    },
  ],
  children: [],
  write: {
    singular: "district",
    fallback: "/pos_districts",
    required: ["dist_id", "name_kh", "name_en", "type"],
    optional: ["province_id"],
    cols: ["dist_id", "name_kh", "name_en", "type", "province_id"],
    numKeys: [],
    softDelete: true,
  },
};

// geo.c md_communes_columns + comm_fields[] { comm_id, name_kh, name_en }
// + opt { district_id }.
export const MD_COMMUNES: MdConfig = {
  table: "communes",
  title: "Communes",
  path: "/pos/communes",
  crudPath: "/pos/communes",
  softDelete: true,
  readOnly: false,
  createOnly: false,
  fields: [
    { name: "comm_id", label: "Code", flags: MdCol.TEXT | MdCol.REQUIRED },
    { name: "name_kh", label: "Khmer Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "name_en", label: "English Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    {
      name: "district_id",
      label: "District", flags: MdCol.FK_SELECT | MdCol.REQUIRED,
      fk: {
        optionsSql:
          "SELECT id, name_kh FROM districts WHERE deleted_at IS NULL ORDER BY name_kh ASC;",
        table: "districts",
        labelCol: "name_kh",
      },
    },
  ],
  children: [],
  write: {
    singular: "commune",
    fallback: "/pos_communes",
    required: ["comm_id", "name_kh", "name_en"],
    optional: ["district_id"],
    cols: ["comm_id", "name_kh", "name_en", "district_id"],
    numKeys: [],
    softDelete: true,
  },
};

// geo.c serve_pos_villages: read_only catalog, GET route alone — no
// write config (webc answers 404 on every /pos/villages POST too).
export const MD_VILLAGES: MdConfig = {
  table: "villages",
  title: "Villages",
  path: "/pos/villages",
  crudPath: "/pos/villages",
  softDelete: false,
  readOnly: true,
  createOnly: false,
  fields: [
    { name: "name_kh", label: "Khmer Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "name_en", label: "English Name", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
  ],
  children: [],
  write: null,
};

// geo.c serve_pos_geo_workspace: the unified v_geo_hierarchy view —
// read_only + soft_delete (the view exposes deleted_at/created_at).
export const MD_GEO: MdConfig = {
  table: "v_geo_hierarchy",
  title: "Geo Locations",
  path: "/pos/geo",
  crudPath: "/pos/villages",
  softDelete: true,
  readOnly: true,
  createOnly: false,
  fields: [
    { name: "province_name", label: "Province", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "district_name", label: "District", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "commune_name", label: "Commune", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "village_name", label: "Village", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "village_code", label: "Code", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
  ],
  children: [],
  write: null,
};

// pos.c md_dictionaries_columns + dict_fields { category, code, label } +
// opt { sort_order } — fields are already display columns (the one geo
// config whose webc form could post without 400ing).
export const MD_DICTIONARIES: MdConfig = {
  table: "dictionaries",
  title: "Dictionaries",
  path: "/pos/dictionaries",
  crudPath: "/pos/dictionaries",
  softDelete: false,
  readOnly: false,
  createOnly: true,
  fields: [
    { name: "category", label: "Category", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "code", label: "Code", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "label", label: "Label", flags: MdCol.TEXT | MdCol.DISPLAY | MdCol.REQUIRED },
    { name: "sort_order", label: "Sort", flags: MdCol.NUM | MdCol.DISPLAY | MdCol.REQUIRED },
  ],
  children: [],
  write: {
    singular: "pos_dict",
    fallback: "/pos_dict",
    required: ["category", "code", "label"],
    optional: ["sort_order"],
    cols: ["category", "code", "label", "sort_order"],
    numKeys: ["sort_order"],
    softDelete: false,
  },
};

export const MD_CONFIGS: Record<string, MdConfig> = {
  provinces: MD_PROVINCES,
  districts: MD_DISTRICTS,
  communes: MD_COMMUNES,
  villages: MD_VILLAGES,
  geo: MD_GEO,
  dictionaries: MD_DICTIONARIES,
  users: MD_USERS,
  user_roles: MD_USER_ROLES,
  customer_interactions: MD_CUSTOMER_INTERACTIONS,
  categories: MD_CATEGORIES,
  products: MD_PRODUCTS,
  product_variants: MD_VARIANTS,
  inventory_stocks: MD_STOCKS,
  product_images: MD_PRODUCT_IMAGES,
  orders: MD_ORDERS,
  order_items: MD_ORDER_ITEMS,
  payments: MD_PAYMENTS,
  deliveries: MD_DELIVERIES,
  cash: MD_SHIFTS,
  customers: MD_CUSTOMERS,
  staff: MD_STAFF,
  org_units: MD_ORG,
  roles: MD_ROLES,
  role_permissions: MD_ROLE_PERMISSIONS,
  permissions: MD_PERMISSIONS,
  languages: MD_I18N,
  translations: MD_TRANSLATIONS,
  system_configs: MD_CONFIG,
  system_alerts: MD_ALERTS,
  reports: MD_REPORTS,
};

// ---- small helpers ------------------------------------------------------

// Display columns in thead/cell order.
export function mdDisplayCols(config: MdConfig): MdField[] {
  return config.fields.filter((f) => mdHas(f.flags, MdCol.DISPLAY));
}

// The query-row key: name normally, the label for a composite (webc leaves
// a composite's name NULL and md_child_query_row falls back to the label).
export function mdBoxKey(f: MdField): string {
  if (f.boxKey !== undefined) return f.boxKey;
  return f.name;
}

// Row SELECT list: leaf fields (display groups flatten to their subs) in
// order, deduped — the edit rows need their stored values to prefill.
function mdSelectExprs(fields: MdField[]): string[] {
  return fields.map((f) => mdSelectExpr(f));
}

// One SELECT entry: plain column as-is, a read_sql column aliased with
// AS (node:sqlite labels unaliased expressions with the expression text —
// the row-data map reads by field name).
function mdSelectExpr(f: MdField): string {
  return f.sql !== undefined ? `(${f.sql}) AS ${f.name}` : f.name;
}

// ---- search (md_search_add / md_where / md_bind_search) ------------------

const MD_MAX_SEARCH_TERMS = 8;
const MD_MAX_SEARCH_TOKENS = 8;

// One ANDed term: the box value split on spaces (every token must match),
// capped at 100 chars / 8 tokens — webc md_search_add exactly.
function addTerm(terms: MdSearchTerm[], col: string | null, raw: string | null): void {
  if (raw === null || raw.length === 0 || terms.length >= MD_MAX_SEARCH_TERMS) return;
  const pattern = raw.length > 100 ? raw.slice(0, 100) : raw;
  const tokens: string[] = [];
  for (const tok of pattern.split(" ")) {
    if (tok.length === 0) continue;
    tokens.push(tok);
    if (tokens.length >= MD_MAX_SEARCH_TERMS * MD_MAX_SEARCH_TOKENS) break;
  }
  if (tokens.length > 0) terms.push({ col, tokens });
}

// serve_master_child's search build: the legacy ?q + ?qcol pair first
// (webc's legacy scope matches only a column WITH a name — composites
// are name-NULL there, so they never scope legacy — col = NULL when the
// scope is unknown), then one term per filled ?q_<col> box over its own
// column. Hidden columns never get a box (md_col_queryable).
export function mdBuildSearch(q: Query, config: MdConfig): MdSearchTerm[] {
  const terms: MdSearchTerm[] = [];
  const display = mdDisplayCols(config);
  const legacy = firstOf(q, "q");
  if (legacy !== null && legacy.length > 0) {
    const qcol = firstOf(q, "qcol") ?? "";
    const scoped =
      display.find(
        (c) => !c.sub && !mdHas(c.flags, MdCol.HIDDEN) && c.name === qcol,
      ) ?? null;
    addTerm(terms, scoped ? scoped.name : null, legacy);
  }
  for (const col of display) {
    if (mdHas(col.flags, MdCol.HIDDEN)) continue;
    addTerm(terms, col.name, firstOf(q, `q_${mdBoxKey(col)}`));
  }
  return terms;
}

export function mdSearchOn(terms: MdSearchTerm[]): boolean {
  return terms.length > 0;
}

// One cell expression: an FK column searches its own id AND the label
// the cell shows (correlated EXISTS over the live parents — webc
// md_append_col_search), everything else CASTs the column / read_sql
// expression. n = placeholders this expression owns per token.
function mdLeafExpr(config: MdConfig, f: MdField): { sql: string; n: number } {
  if (f.fk) {
    return {
      sql:
        `(CAST(${f.name} AS TEXT) LIKE ? OR EXISTS (SELECT 1 FROM ${f.fk.table} mdq ` +
        `WHERE mdq.deleted_at IS NULL AND mdq.id = ${config.table}.${f.name} ` +
        `AND CAST(mdq.${f.fk.labelCol} AS TEXT) LIKE ?))`,
      n: 2,
    };
  }
  return { sql: `CAST(${f.sql ?? f.name} AS TEXT) LIKE ?`, n: 1 };
}

// A composite counts as ONE scope matching any of its parts (webc:
// subcols OR'd inside one parenthesized group).
function mdFieldExpr(config: MdConfig, f: MdField): { sql: string; n: number } {
  if (f.sub && f.sub.length > 0) {
    const parts = f.sub.map((s) => mdLeafExpr(config, s));
    return {
      sql: `(${parts.map((p) => p.sql).join(" OR ")})`,
      n: parts.reduce((acc, p) => acc + p.n, 0),
    };
  }
  return mdLeafExpr(config, f);
}

// md_where: soft-delete scope + one parenthesized cell group PER TOKEN
// (LIKE over the scoped column — or every displayed column), groups ANDed.
// Returns the WHERE text plus the LIKE params in bind order (token-outer,
// expression-inner — md_bind_search's loop; each token repeats the whole
// group).
function mdWhere(
  config: MdConfig,
  showDeleted: boolean,
  terms: MdSearchTerm[],
): { where: string; params: string[] } {
  let where = "";
  let joiner = " WHERE ";
  if (config.softDelete) {
    where = showDeleted ? " WHERE deleted_at IS NOT NULL" : " WHERE deleted_at IS NULL";
    joiner = " AND ";
  }
  const params: string[] = [];
  const display = mdDisplayCols(config);
  for (const term of terms) {
    const scoped =
      term.col !== null ? display.find((c) => c.name === term.col) : undefined;
    const cols =
      term.col !== null ? (scoped !== undefined ? [scoped] : []) : display;
    const exprs = cols.map((c) => mdFieldExpr(config, c));
    if (exprs.length === 0) continue;
    const group = `(${exprs.map((e) => e.sql).join(" OR ")})`;
    for (const tok of term.tokens) {
      where += `${joiner}${group}`;
      joiner = " AND ";
      // one bind per placeholder of each ORed expression
      for (const e of exprs) {
        for (let k = 0; k < e.n; ++k) params.push(`%${tok}%`);
      }
    }
  }
  return { where, params };
}

// md_count_masters. A NULL search (the trash badge) ignores the filter.
export function mdCount(config: MdConfig, showDeleted: boolean, terms: MdSearchTerm[]): number {
  const { where, params } = mdWhere(config, showDeleted, terms);
  const row = queryOne<{ c: number }>(
    `SELECT count(*) AS c FROM ${config.table}${where};`,
    ...params,
  );
  return Number(row?.c ?? 0);
}

// ---- master loading -----------------------------------------------------

// md_load_master_with_children without the child window (lazy in the
// port): SELECT id + columns ... ORDER BY created_at DESC LIMIT/OFFSET.
export function mdLoadMasters(
  config: MdConfig,
  info: PageInfo,
  showDeleted: boolean,
  terms: MdSearchTerm[],
): MdRow[] {
  const { where, params } = mdWhere(config, showDeleted, terms);
  const fields = mdLeafFields(config.fields);
  const rows = queryAll<Record<string, unknown>>(
    `SELECT id, ${mdSelectExprs(fields).join(", ")} FROM ${config.table}${where} ` +
      `ORDER BY created_at DESC LIMIT ? OFFSET ?;`,
    ...params,
    info.perPage,
    info.offset,
  );
  return rows.map((r) => {
    const data: Record<string, string> = {};
    for (const f of fields) {
      const v = r[f.name];
      data[f.name] = v === null || v === undefined ? "" : String(v);
    }
    return { id: String(r.id ?? ""), data };
  });
}

// page_info_parse_session for the master window (query ?per_page= first,
// then the webc_per_page cookie) + the real total.
export function mdMasterInfo(
  q: Query,
  cookie: string | undefined,
  config: MdConfig,
  showDeleted: boolean,
  terms: MdSearchTerm[],
): PageInfo {
  const info = pageInfoParseSession(q, cookie, "page");
  pageInfoFinish(info, mdCount(config, showDeleted, terms));
  return info;
}

// ---- child loading (the lazy tab fragment) ------------------------------

// md_child_where: the fk condition (+ subquery), then the soft-delete
// filter — which md_child_where drops entirely when the child has no
// soft_delete (all three geo children), so deleted rows stay visible.
function childWhere(child: MdChild, showDeleted: boolean): string {
  const fk =
    child.fkCondition !== null
      ? child.fkCondition
      : `${child.fkColumn} = ?`;
  if (!child.softDelete) return fk;
  return `${fk} AND deleted_at ${showDeleted ? "IS NOT NULL" : "IS NULL"}`;
}

// The child's own write config (MD_CONFIGS[child.table]) — null means the
// child has no registered write routes (villages) and its tab renders no
// code input / FK select.
export function mdChildWrite(child: MdChild): MdWrite | null {
  if (child.write !== undefined) return child.write;
  return MD_CONFIGS[child.table]?.write ?? null;
}

// Child windows key off ?<table>_page / ?<table>_per_page only — webc
// page_info_parse (no session cookie), default 20.
export function childInfo(q: Query, child: MdChild): PageInfo {
  return pageInfoParse(q, `${child.table}_page`, `${child.table}_per_page`);
}

export function childCount(child: MdChild, masterId: string, showDeleted: boolean): number {
  const row = queryOne<{ c: number }>(
    `SELECT count(*) AS c FROM ${child.table} WHERE ${childWhere(child, showDeleted)};`,
    masterId,
  );
  return Number(row?.c ?? 0);
}

// md_child rows: id + display columns + the FK column (edit-row prefill)
// + the form-only code column, windowed by the child page, ORDER BY id
// DESC (load_child_rows).
export function loadChildRows(
  child: MdChild,
  masterId: string,
  info: PageInfo,
  showDeleted: boolean,
): MdRow[] {
  const leaf = mdLeafFields(child.columns);
  const names = leaf.map((f) => f.name);
  const exprs = mdSelectExprs(leaf);
  // The FK column (edit-row prefill) and the form-only code column ride
  // along when they are not display columns (webc reads them positionally
  // from its own SELECT list).
  if (!names.includes(child.fkColumn)) {
    names.push(child.fkColumn);
    exprs.push(child.fkColumn);
  }
  if (child.codeField && !names.includes(child.codeField.name)) {
    names.push(child.codeField.name);
    exprs.push(child.codeField.name);
  }
  const rows = queryAll<Record<string, unknown>>(
    `SELECT id, ${exprs.join(", ")} FROM ${child.table} ` +
      `WHERE ${childWhere(child, showDeleted)} ` +
      `ORDER BY id DESC LIMIT ? OFFSET ?;`,
    masterId,
    info.perPage,
    info.offset,
  );
  return rows.map((r) => {
    const data: Record<string, string> = {};
    for (const c of names) {
      const v = r[c];
      data[c] = v === null || v === undefined ? "" : String(v);
    }
    return { id: String(r.id ?? ""), data };
  });
}

// ---- option lists -------------------------------------------------------

export type MdOption = { id: string; label: string };

function loadOptions(sql: string, ...params: string[]): MdOption[] {
  return queryAll<Record<string, unknown>>(sql, ...params).map((r) => {
    const keys = Object.keys(r);
    const id = r.id === null || r.id === undefined ? "" : String(r.id);
    const raw = keys.length > 1 ? r[keys[1]] : r.id;
    let label = "";
    if (raw !== null && raw !== undefined) label = String(raw);
    return { id, label };
  });
}

// Master-form FK selects: the whole live parent list (webc
// md_fk_options_where: deleted_at IS NULL, ordered by label).
export function masterFkOptions(field: MdField): MdOption[] {
  if (!field.fk) return [];
  return loadOptions(field.fk.optionsSql);
}

// md_col_load_options: suggestions for one leaf field — explicit choices,
// the parent id/label list for fk-backed fields, or the column's own
// DISTINCT values for a plain INPUT_SELECT (products.name ...), capped at
// 200 like webc. Non-select fields have no option list.
export function mdFieldOptions(
  field: MdField,
  table: string,
  softDelete: boolean,
): MdOption[] {
  if (field.choices !== undefined) {
    return field.choices.map((c) =>
      typeof c === "string"
        ? { id: c, label: c }
        : { id: c.value, label: c.label },
    );
  }
  if (field.fk) return masterFkOptions(field);
  if (mdKind(field.flags) !== MdCol.INPUT_SELECT) return [];
  const expr = field.sql !== undefined ? field.sql : field.name;
  const soft = softDelete ? " AND deleted_at IS NULL" : "";
  const rows = queryAll<Record<string, unknown>>(
    `SELECT DISTINCT ${expr} AS label FROM ${table} ` +
      `WHERE ${expr} IS NOT NULL AND ${expr} != ''${soft} ` +
      `ORDER BY ${expr} ASC LIMIT 200;`,
  );
  const out: MdOption[] = [];
  for (const r of rows) {
    const v = r.label === null || r.label === undefined ? "" : String(r.label);
    if (v !== "") out.push({ id: v, label: v });
  }
  return out;
}

// The scoped child add/edit-row select: parents valid for THIS master row.
export function childFkOptions(child: MdChild, masterId: string): MdOption[] {
  return loadOptions(child.fkOptionsSql, masterId);
}

// md_fk_display's ungated fallback: a stored parent outside the live/
// scoped option list still renders its label, not a raw id.
export function fkFallbackLabel(field: MdField | undefined, id: string): string {
  if (!field?.fk || id.length === 0) return id;
  const row = queryOne<Record<string, unknown>>(
    `SELECT ${field.fk.labelCol} AS label FROM ${field.fk.table} WHERE id = ?;`,
    id,
  );
  const v = row?.label;
  return v === null || v === undefined || String(v).length === 0 ? id : String(v);
}

// geo_cascade_chosen: the stored village's commune/district/province, so a
// row's edit form opens on its own branch without a client round-trip.
export type MdGeoChain = { province: string; district: string; commune: string };

export function geoChainFor(villageId: string): MdGeoChain | null {
  if (villageId.length === 0) return null;
  const row = queryOne<Record<string, unknown>>(
    "SELECT COALESCE(d.province_id, '') AS province, " +
      "COALESCE(c.district_id, '') AS district, " +
      "COALESCE(v.commune_id, '') AS commune " +
      "FROM villages v " +
      "LEFT JOIN communes c ON c.id = v.commune_id " +
      "LEFT JOIN districts d ON d.id = c.district_id " +
      "WHERE v.id = ? LIMIT 1;",
    villageId,
  );
  if (row === undefined) return null;
  return {
    province: String(row.province ?? ""),
    district: String(row.district ?? ""),
    commune: String(row.commune ?? ""),
  };
}

export function childFkFallbackLabel(child: MdChild, id: string): string {
  if (id.length === 0) return id;
  const row = queryOne<Record<string, unknown>>(
    `SELECT ${child.fkLabelCol} AS label FROM ${child.fkTable} WHERE id = ?;`,
    id,
  );
  const v = row?.label;
  return v === null || v === undefined || String(v).length === 0 ? id : String(v);
}

// ---- write handlers (SERVE_CREATE / UPDATE / SOFT_DELETE / RESTORE) -----

// Generated from the field list so the SQL matches geo.c/pos.c byte for
// byte: INSERT binds the cols in write order; UPDATE COALESCE(NULLIF(?,
// ''), col)s each one (empty keeps the stored value) — webc's update SQL.
export type WriteTarget = { table: string; write: MdWrite };

// Narrow a config for its route handlers: the six configs ship `write`
// only where webc registers write routes (villages/geo/dict update…).
export function mdWriteTarget(config: MdConfig): WriteTarget {
  if (config.write === null) throw new Error(`no write config: ${config.table}`);
  return { table: config.table, write: config.write };
}

function buildInsertSql(target: WriteTarget): string {
  const { table, write } = target;
  if (write.insertSql !== undefined) return write.insertSql;
  return `INSERT INTO ${table} (${write.cols.join(", ")}) VALUES (${write.cols
    .map(() => "?")
    .join(", ")});`;
}

function buildUpdateSql(target: WriteTarget): string {
  const { table, write } = target;
  if (write.updateSql !== undefined) return write.updateSql;
  const cols = write.updateCols ?? write.cols;
  const sets = cols.map((c) => `${c} = COALESCE(NULLIF(?, ''), ${c})`).join(", ");
  return `UPDATE ${table} SET ${sets} WHERE id = ?;`;
}

// SERVE_EXTRACT_FIELDS + SERVE_EXTRACT_OPT_FIELDS: required keys come
// from the body only (missing key or empty values[0] -> 400); optional
// keys fall body -> query -> "" (a present-but-empty body value must not
// shadow the query string — child forms carry the FK in the body).
function extractFields(
  form: FormData,
  searchParams: URLSearchParams,
  write: MdWrite,
): Record<string, string> | Response {
  const vals: Record<string, string> = {};
  for (const key of write.required) {
    const v = formText(form, key);
    if (v === null) return errorPage(400, "400 Bad Request");
    vals[key] = v;
  }
  if (write.required.length > 0 && vals[write.required[0]].length === 0) {
    return errorPage(400, "400 Bad Request");
  }
  for (const key of write.optional) {
    let v = formText(form, key);
    if (v === null || v.length === 0) v = searchParams.get(key) ?? "";
    vals[key] = v;
  }
  return vals;
}

function writeOutcome(msg: string | null, write: MdWrite): Response | null {
  if (msg === null) return null;
  if (isUniqueMsg(msg)) return uniquePage(write.singular, msg);
  return errorPage(500, "500 Internal Server Error");
}

type RouteCtx = { params: Promise<{ id: string }> };

// Delete/restore forms carry no required body; a missing/odd content-type
// must not turn the audit reason read into a 500.
async function auditReason(request: NextRequest): Promise<string> {
  try {
    const form = await request.formData();
    return formText(form, "reason") ?? "";
  } catch {
    return "";
  }
}

// SERVE_CREATE(plural, singular, fields, opt_fields).
export function mdCreateHandler(target: WriteTarget) {
  const insert = buildInsertSql(target);
  const { write } = target;
  return async function POST(request: NextRequest): Promise<Response> {
    const form = await request.formData();
    const vals = extractFields(form, request.nextUrl.searchParams, write);
    if (vals instanceof Response) return vals;
    const binds = write.cols.map((c) => {
      const v = vals[c];
      if (v.length === 0) {
        if (write.numKeys.includes(c)) return 0;
        if (write.insertNull && write.insertNull.includes(c)) return null;
        if (write.defaults && write.defaults[c] !== undefined) {
          return write.defaults[c];
        }
      }
      return v;
    });
    const actor = await auditActor();
    const reqInfo = auditRequestFromNext(request);
    const reason = formText(form, "reason") ?? "";
    const msg = dbRun(() => {
      db.prepare(insert).run(...binds);
      const id = auditLastInsertId(target.table);
      auditLog({
        request: reqInfo,
        table: target.table,
        recordId: id ?? "",
        action: "INSERT",
        newValues: id ? auditSnapshot(target.table, id) : null,
        reason,
        actor,
      });
    });
    const err = writeOutcome(msg, write);
    if (err) return err;
    return redirect302(request, write.fallback);
  };
}

// SERVE_UPDATE: id gate -> extract -> COALESCE update -> 302.
export function mdUpdateHandler(target: WriteTarget) {
  const update = buildUpdateSql(target);
  const { write } = target;
  return async function POST(request: NextRequest, { params }: RouteCtx): Promise<Response> {
    const { id } = await params;
    if (!idValid(id)) return errorPage(404, "404 Not Found");
    const form = await request.formData();
    const vals = extractFields(form, request.nextUrl.searchParams, write);
    if (vals instanceof Response) return vals;
    const binds = (write.updateCols ?? write.cols).map((c) => vals[c]);
    const actor = await auditActor();
    const reqInfo = auditRequestFromNext(request);
    const reason = formText(form, "reason") ?? "";
    const msg = dbRun(() => {
      const oldValues = auditSnapshot(target.table, id);
      db.prepare(update).run(...binds, id);
      auditLog({
        request: reqInfo,
        table: target.table,
        recordId: id,
        action: "UPDATE",
        oldValues,
        newValues: auditSnapshot(target.table, id),
        reason,
        actor,
      });
    });
    const err = writeOutcome(msg, write);
    if (err) return err;
    return redirect302(request, write.fallback);
  };
}

// SERVE_SOFT_DELETE + SERVE_SOFT_DELETE's restore half.
export function mdDeleteHandler(target: WriteTarget) {
  const { table, write } = target;
  const sql = `UPDATE ${table} SET deleted_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now') WHERE id = ?;`;
  return async function POST(request: NextRequest, { params }: RouteCtx): Promise<Response> {
    const { id } = await params;
    if (!idValid(id)) return errorPage(404, "404 Not Found");
    const actor = await auditActor();
    const reqInfo = auditRequestFromNext(request);
    const reason = await auditReason(request);
    const msg = dbRun(() => {
      const oldValues = auditSnapshot(table, id);
      db.prepare(sql).run(id);
      auditLog({
        request: reqInfo,
        table,
        recordId: id,
        action: "SOFT_DELETE",
        oldValues,
        newValues: auditSnapshot(table, id),
        reason,
        actor,
      });
    });
    if (msg !== null) return errorPage(500, "500 Internal Server Error");
    return redirect302(request, write.fallback);
  };
}

export function mdRestoreHandler(target: WriteTarget) {
  const { table, write } = target;
  const sql = `UPDATE ${table} SET deleted_at = NULL WHERE id = ?;`;
  return async function POST(request: NextRequest, { params }: RouteCtx): Promise<Response> {
    const { id } = await params;
    if (!idValid(id)) return errorPage(404, "404 Not Found");
    const actor = await auditActor();
    const reqInfo = auditRequestFromNext(request);
    const reason = await auditReason(request);
    const msg = dbRun(() => {
      const oldValues = auditSnapshot(table, id);
      db.prepare(sql).run(id);
      auditLog({
        request: reqInfo,
        table,
        recordId: id,
        action: "RESTORE",
        oldValues,
        newValues: auditSnapshot(table, id),
        reason,
        actor,
      });
    });
    if (msg !== null) return errorPage(500, "500 Internal Server Error");
    return redirect302(request, write.fallback);
  };
}

// GET on a write route: webc's route table registers POST only, so the
// method gate answers 404 before any handler runs.
export function mdGet404(): Response {
  return errorPage(404, "404 Not Found");
}
