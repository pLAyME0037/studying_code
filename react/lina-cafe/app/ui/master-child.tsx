import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { notFound } from "next/navigation";
import { AdminChrome } from "./admin-chrome";
import { GeoPicker } from "./geo-picker";
import { MdCreateHelperPane } from "./md-create-helper";
import { Pagination } from "./pagination";
import { getI18n } from "@/app/lib/i18n";
import { idValid } from "@/app/lib/crud";
import {
  type MdChild,
  type MdChoice,
  type MdConfig,
  type MdField,
  type MdGeoChain,
  type MdOption,
  type MdRow,
  type MdSearchTerm,
  childCount,
  childFkFallbackLabel,
  childFkOptions,
  childInfo,
  fkFallbackLabel,
  geoChainFor,
  loadChildRows,
  masterFkOptions,
  mdBuildSearch,
  mdBoxKey,
  mdChildWrite,
  mdCount,
  mdFieldOptions,
  mdDisplayCols,
  mdLeafFields,
  mdLoadMasters,
  mdMasterInfo,
  mdSearchOn,
} from "@/app/lib/master-child";
import {
  PER_COOKIE,
  type Query,
  firstOf,
  pageFragmentRequested,
  pageInfoFinish,
} from "@/app/lib/paging";
import { MdCol, mdHas, mdKind } from "@/app/lib/md-flags";

// display/component/master_child.h.tt + md_child_{tab,rows,add_row,
// query_row}.h.tt — the master/detail list page. Every class string below
// is copied verbatim from those templates; the structure differs only
// where slice 6 was approved to differ (see PLAN.md):
//   * forms gain the id-code + FK fields webc's write handlers require
//     (webc's geo4 create/update always answers 400);
//   * child tabs render as empty shells and load on first open via
//     ?child=<table>&master=<id>&fragment=1 (webc renders every child
//     window eagerly for every master row).
//
// Three response shapes from one component:
//   1. full page        -> admin chrome + #mc-root (master_child.h.tt);
//   2. master fragment  -> #pg-frag + tbody#mc-tbody + nav (PaginationSwitcher);
//   3. child fragment   -> one .tab-content (mdTabLoad's lazy fetch).

type Tr = (key: string, fallback: string) => string;

// master_child.h.tt's inline 400 ms query debounce, copied verbatim at the
// same position in the document. In webc_pos this script is emitted BEFORE
// the query-row inputs it binds (verified live: script ends byte 37625,
// first data-md-qbox at 41327), so boxes.length === 0 and it never binds —
// the port keeps it exactly where webc has it (markup parity) and records
// the finding as a webc bug rather than silently "fixing" the position.
const MD_QUERY_DEBOUNCE = `
    (function () {
        var boxes = document.querySelectorAll('[data-md-qbox]');
        if (!boxes.length) return;
        var f = document.getElementById('md-query-form');
        var timer;
        function kick() {
            clearTimeout(timer);
            timer = setTimeout(function () { f.submit(); }, 400);
        }
        for (var i = 0; i < boxes.length; ++i) {
            boxes[i].addEventListener('input', kick);
            boxes[i].addEventListener('change', kick);
        }
        for (var j = 0; j < boxes.length; ++j) {
            if (boxes[j].value) {
                boxes[j].focus();
                if (boxes[j].tagName === 'INPUT') {
                    boxes[j].setSelectionRange(boxes[j].value.length,
                                               boxes[j].value.length);
                }
                break;
            }
        }
    })();
`;

const INPUT_SM =
  "w-full px-0.5 py-1.5 text-sm border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-white";
const INPUT_SM_FLEX =
  "px-0.5 py-1.5 text-sm border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-white";
const CREATE_INPUT =
  "w-full px-2 py-2 text-base border cat:border-gray-300 cat:bg-gray-50 cat:text-gray-700";

function choiceValue(c: MdChoice): string {
  if (typeof c === "string") return c;
  return c.value;
}

function choiceLabel(c: MdChoice): string {
  if (typeof c === "string") return c;
  return c.label;
}

// Edit rows carry the value the SELECT produced (the read_sql label for a
// mapped enum); the <select> stores/sends the choice value, so match the
// stored value first and then the label.
function choiceDefault(field: MdField, value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const choices = field.choices;
  if (choices === undefined) return value;
  for (const c of choices) {
    if (choiceValue(c) === value) return value;
  }
  for (const c of choices) {
    if (choiceLabel(c) === value) return choiceValue(c);
  }
  return value;
}

// ---- icons (verbatim path data from the templates) ----------------------

function IconEdit() {
  return (
    <svg suppressHydrationWarning className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z"
      />
    </svg>
  );
}

function IconTrash() {
  return (
    <svg suppressHydrationWarning className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16"
      />
    </svg>
  );
}

function IconRestore() {
  return (
    <svg suppressHydrationWarning className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
      />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg suppressHydrationWarning className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
    </svg>
  );
}

function IconX() {
  return (
    <svg suppressHydrationWarning className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
    </svg>
  );
}

function IconSearch() {
  return (
    <svg suppressHydrationWarning className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M21 21l-4.35-4.35M17 11a6 6 0 11-12 0 6 6 0 0112 0z"
      />
    </svg>
  );
}

function IconPlus() {
  return (
    <svg suppressHydrationWarning className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
      <path strokeLinecap="round" strokeLinejoin="round" d="M12 4v16m8-8H4" />
    </svg>
  );
}

// master_child.h.tt's expand button (the JS swaps it for its own 20x20
// eye-close glyph once opened — ListExpandSwitcher.js keeps those).
function IconEye() {
  return (
    <svg suppressHydrationWarning
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

// ---- field controls -----------------------------------------------------

// One form input (create form, master edit row, child add/edit rows).
// `value` undefined = empty (create/add); prefilled rows use defaultValue
// so React never flags a controlled input without onChange.
// Composite fields never reach this function (their subs do).
function MdFieldControl({
  field,
  value,
  formId,
  options,
  className,
}: {
  field: MdField;
  value?: string;
  formId?: string;
  options?: MdOption[];
  className: string;
}) {
  if (mdHas(field.flags, MdCol.FK_CASCADE)) {
    // fk_cascade: the four-level geo picker replaces the single select and
    // ships only the stored village + its chain (webc master_child.h.tt
    // line 493); the ancestor lists arrive once per page.
    let storedLabel = "";
    let chain: MdGeoChain | null = null;
    if (value !== undefined && value !== "") {
      storedLabel = fkFallbackLabel(field, value);
      chain = geoChainFor(value);
    }
    return (
      <GeoPicker
        name={field.name}
        formId={formId}
        required={mdHas(field.flags, MdCol.REQUIRED)}
        defaultValue={value}
        defaultLabel={storedLabel}
        defaultChain={chain}
        className={className}
      />
    );
  }
  if (field.fk) {
    const isInputSelect = mdKind(field.flags) === MdCol.INPUT_SELECT;
    return (
      <FkSelect
        name={field.name}
        options={options ?? []}
        nullable={!mdHas(field.flags, MdCol.REQUIRED)}
        required={mdHas(field.flags, MdCol.REQUIRED)}
        value={value}
        formId={formId}
        ariaLabel={field.label}
        className={className}
        fuzzySelect={isInputSelect}
        fallbackLabel={(id) => fkFallbackLabel(field, id)}
      />
    );
  }
  if (field.choices !== undefined) {
    const choices = field.choices;
    const count = choices.length;
    const required = mdHas(field.flags, MdCol.REQUIRED);
    if (mdHas(field.flags, MdCol.CHECKBOX)) {
      const onVal = count >= 2 ? choiceValue(choices[count - 1]) : count > 0 ? choiceValue(choices[0]) : "1";
      const offVal = count >= 2 ? choiceValue(choices[0]) : "";
      const checked = value !== undefined && value === onVal;
      return (
        <>
          <label className="inline-flex items-center gap-1 p-1 text-sm border cat:border-gray-300 cat:bg-gray-50 cat:text-gray-700 cursor-pointer">
            <input
              form={formId}
              type="checkbox"
              name={field.name}
              value={onVal}
              data-md-checkbox="1"
              defaultChecked={checked}
              aria-label={field.label}
            />
            <span>{field.label}</span>
          </label>
          {offVal !== "" && (
            <input
              form={formId}
              type="hidden"
              name={field.name}
              value={offVal}
              data-md-checkbox-off="1"
            />
          )}
        </>
      );
    }
    if (mdHas(field.flags, MdCol.RADIO)) {
      return (
        <div className="flex flex-wrap gap-1" role="radiogroup" data-md-choice-kind="radio">
          {choices.map((c, i) => {
            const cv = choiceValue(c);
            return (
              <label
                key={cv}
                className="inline-flex items-center gap-1 p-1 text-sm border cat:border-gray-300 cat:bg-gray-50 cat:text-gray-700 cursor-pointer"
              >
                <input
                  form={formId}
                  type="radio"
                  name={field.name}
                  value={cv}
                  required={i === 0 && !required ? false : i === 0 && required ? true : undefined}
                  defaultChecked={value !== undefined && value === cv}
                />
                <span>{choiceLabel(c)}</span>
              </label>
            );
          })}
        </div>
      );
    }
    return (
      <select
        name={field.name}
        form={formId}
        required={required}
        defaultValue={choiceDefault(field, value)}
        className={className}
      >
        {choices.map((c) => (
          <option key={choiceValue(c)} value={choiceValue(c)}>
            {choiceLabel(c)}
          </option>
        ))}
      </select>
    );
  }
  const kind = mdKind(field.flags);
  if (kind === MdCol.IMG) {
    return <ImgInput field={field} value={value} formId={formId} />;
  }
  if (kind === MdCol.INPUT_SELECT) {
    return (
      <input
        name={field.name}
        form={formId}
        type="text"
        list={`qdl_${field.name}`}
        data-md-fuzzy="input-select"
        autoComplete="off"
        required={mdHas(field.flags, MdCol.REQUIRED)}
        defaultValue={value}
        className={className}
      />
    );
  }
  if (kind === MdCol.DATE) {
    return (
      <input
        name={field.name}
        form={formId}
        type="date"
        data-md-date-input="1"
        defaultValue={mdDateInput(value)}
        className={className}
      />
    );
  }
  if (kind === MdCol.TIME) {
    return (
      <input
        name={field.name}
        form={formId}
        type="time"
        data-md-time-input="1"
        defaultValue={mdTimeInput(value)}
        className={className}
      />
    );
  }
  if (kind === MdCol.TEXTAREA) {
    return (
      <textarea
        name={field.name}
        form={formId}
        rows={1}
        required={mdHas(field.flags, MdCol.REQUIRED)}
        defaultValue={value}
        className={className}
      />
    );
  }
  if (kind === MdCol.NUM) {
    return (
      <input
        name={field.name}
        form={formId}
        type="number"
        step="any"
        required={mdHas(field.flags, MdCol.REQUIRED)}
        defaultValue={value}
        className={className}
      />
    );
  }
  return (
    <input
      name={field.name}
      form={formId}
      type="text"
      required={mdHas(field.flags, MdCol.REQUIRED)}
      defaultValue={value}
      className={className}
    />
  );
}

// master_child.h.tt's COL_TYPE_IMG control: round preview + Choose label
// wrapping the hidden file input (ImageUpload.js enhances it in place).
function ImgInput({
  field,
  value,
  formId,
}: {
  field: MdField;
  value?: string;
  formId?: string;
}) {
  const has = value !== undefined && value.length > 0;
  return (
    <div className="relative flex items-center gap-2" data-img-upload="">
      <div className="relative w-10 h-10 overflow-hidden cat:bg-gray-200 border cat:border-gray-300 flex items-center justify-center shrink-0">
        <svg
          data-img-placeholder=""
          className={
            (has ? "hidden " : "") + "w-5 h-5 cat:text-gray-500"
          }
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2"
            d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
          />
        </svg>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          data-img-preview=""
          alt=""
          src={has ? value : undefined}
          className={(has ? "" : "hidden ") + "absolute inset-0 w-full h-full object-cover"}
        />
      </div>
      <div className="flex flex-col gap-0.5 items-start min-w-0">
        <label className="relative inline-flex items-center gap-1 px-2 py-1 text-xs border cat:border-gray-300 cat:bg-gray-50 cat:hover:bg-gray-300 cat:text-gray-700 cursor-pointer">
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"
            />
          </svg>
          Choose
          <input
            form={formId}
            name={field.name}
            type="file"
            accept="image/png,image/jpeg,image/gif,image/webp"
            className="hidden"
            data-img-input=""
          />
        </label>
        <div className="flex items-center gap-1.5 text-[11px] cat:text-gray-500">
          <button
            type="button"
            data-img-crop=""
            className="hidden p-1 text-[11px] border cat:border-gray-300 cat:hover:bg-gray-300 darkcat:bg-gray-700 darkcat:hover:bg-gray-600 cursor-pointer"
          >
            Crop
          </button>
          <span data-img-name="" className="truncate max-w-[7rem]">
            {imgNameLabel(has)}
          </span>
        </div>
      </div>
    </div>
  );
}

function imgNameLabel(has: boolean): string {
  if (has) return "current photo";
  return "no file";
}

// src/helper/cells.c md_date_input: the first 10 chars (date input value).
function mdDateInput(iso: string | undefined): string {
  if (iso === undefined) return "";
  if (iso.length < 10) return iso;
  return iso.slice(0, 10);
}

// src/helper/cells.c md_time_input: best-effort stored time -> 24h HH:MM.
function mdTimeInput(time: string | undefined): string {
  if (time === undefined || time === "") return "";
  const trimmed = time.trim();
  const m = /^(\d+):(\d+)(?::\d{2})?(?:\s*([AaPp][Mm]))?$/.exec(trimmed);
  if (m === null) return time;
  let h = Number(m[1]);
  const mi = Number(m[2]);
  const ap = m[3] === undefined ? "" : m[3].toUpperCase();
  if (ap === "AM") {
    if (h === 12) h = 0;
    if (h < 1 || h > 12) return time;
  } else if (ap === "PM") {
    if (h < 1 || h > 12) return time;
    if (h !== 12) h += 12;
  }
  if (h < 0 || h > 23 || mi < 0 || mi > 59) return time;
  return `${pad2(h)}:${pad2(mi)}`;
}

const MD_MONTHS = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

// md_date_human: "DD Mon YYYY" or "DD Mon YYYY, HH:MM", UTC -> local.
// Unparseable input is returned untouched, exactly like the C helper.
function mdDateHuman(iso: string): string {
  if (iso === "") return "";
  const m = /^(\d+)-(\d+)-(\d+)\D(\d+):(\d+)/.exec(iso);
  const d3 = /^(\d+)-(\d+)-(\d+)/.exec(iso);
  if (d3 === null) return iso;
  const y = Number(d3[1]);
  const mo = Number(d3[2]);
  const d = Number(d3[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return iso;
  if (m === null) {
    return `${pad2(d)} ${MD_MONTHS[mo - 1]} ${pad4(y)}`;
  }
  const ep = Date.UTC(y, mo - 1, d, Number(m[4]), Number(m[5]));
  const loc = new Date(ep);
  return (
    `${pad2(loc.getDate())} ${MD_MONTHS[loc.getMonth()]} ${pad4(loc.getFullYear())}, ` +
    `${pad2(loc.getHours())}:${pad2(loc.getMinutes())}`
  );
}

function pad2(n: number): string {
  if (n < 10) return `0${n}`;
  return `${n}`;
}

function pad4(n: number): string {
  return `${n}`.padStart(4, "0");
}

// cell_avatar's status accent: ACTIVE blue, INACTIVE peach, SUSPENDED red.
function statusAccent(status: string): string {
  if (status === "ACTIVE") return "blue";
  if (status === "INACTIVE") return "peach";
  if (status === "SUSPENDED") return "red";
  return "";
}

// One data cell. Plain columns print their stored value (webc prints
// disp[], which equals the value for every non-FK column — FK labels are
// resolved at load time below); composites run cells.c's renderer.
function MdCell({
  field,
  row,
  fkOptions,
}: {
  field: MdField;
  row: MdRow;
  fkOptions?: Map<string, MdOption[]>;
}) {
  if (field.sub !== undefined && field.sub.length > 0) {
    return <MdCompositeCell field={field} row={row} />;
  }
  const shown = mdCellText(field, row, fkOptions);
  return <div dangerouslySetInnerHTML={{ __html: shown }} />;
}

// md_fk_display: the label from the option list, else a fallback lookup
// (fn), else the raw id. Non-FK columns show their stored value.

function mdCellText(
  field: MdField,
  row: MdRow,
  fkOptions?: Map<string, MdOption[]>,
): string {
  const value = row.data[field.name] ?? "";
  if (field.fk) {
    const options = fkOptions?.get(field.name) ?? [];
    const hit = options.find((o) => o.id === value);
    if (hit !== undefined) return hit.label;
    return fkFallbackLabel(field, value);
  }
  if (mdKind(field.flags) === MdCol.DATE) return mdDateHuman(value);
  if (mdKind(field.flags) === MdCol.TIME) return mdTimeInput(value);
  const txt = value.trimStart();
  const t_json = txt.length > 0 && (txt[0] === "{" || txt[0] === "[");
  if (t_json) {
    return `<div class="flex items-baseline gap-1 min-w-0 max-w-[32rem]"><span class="shrink-0 px-1 cat:bg-gray-400 cat:text-gray-600 text-[10px] font-mono">${txt[0] === "[" ? "[…]" : "{…}"}</span><span class="truncate font-mono text-[11px]">${value}</span></div>`;
  }
  return `<div class="line-clamp-2 whitespace-pre-wrap break-words max-w-[32rem] text-[11px] font-mono">${value}</div>`;
}

function MdCompositeCell({ field, row }: { field: MdField; row: MdRow }) {
  const parts = field.sub ?? [];
  const values = parts.map((p) => row.data[p.name] ?? "");
  if (field.style === "avatar") {
    return <AvatarCell values={values} />;
  }
  if (field.style === "activity") {
    return <ActivityCell values={values} />;
  }
  if (field.style === "badge") {
    return <BadgeCell value={values[0] ?? ""} />;
  }
  if (field.style === "diff") {
    return <DiffCell before={values[0] ?? ""} after={values[1] ?? ""} />;
  }
  return <StackCell parts={parts} values={values} />;
}

// Severity pill: CRITICAL red, WARN amber, INFO blue, anything else grey.
function BadgeCell({ value }: { value: string }) {
  let cls =
    "bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-200";
  if (value === "CRITICAL") {
    cls = "bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-200";
  } else if (value === "WARN") {
    cls = "bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-200";
  } else if (value === "INFO") {
    cls = "bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-200";
  }
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${cls}`}
    >
      {value === "" ? "-" : value}
    </span>
  );
}

// Before/after JSON diff: old on red, new on green.
function DiffCell({ before, after }: { before: string; after: string }) {
  return (
    <div className="flex flex-col gap-0.5 text-[11px] font-mono max-w-[30rem]">
      <div
        className="truncate px-1 py-0.5 bg-red-50 text-red-700 dark:bg-red-900/40 dark:text-red-200"
        title={before}
      >
        - {before === "" ? "(none)" : before}
      </div>
      <div
        className="truncate px-1 py-0.5 bg-green-50 text-green-700 dark:bg-green-900/40 dark:text-green-200"
        title={after}
      >
        + {after === "" ? "(none)" : after}
      </div>
    </div>
  );
}

const STACK_RANK = [
  "text-gray-900 dark:text-gray-100 font-medium",
  "text-gray-700 dark:text-gray-300",
  "text-gray-500 dark:text-gray-400",
  "text-gray-400 dark:text-gray-500",
];

function StackCell({ parts, values }: { parts: MdField[]; values: string[] }) {
  return (
    <div className="flex flex-col leading-tight">
      {values.map((v, i) => (
        <span
          key={parts[i].name}
          className={`text-xs ${STACK_RANK[Math.min(i, STACK_RANK.length - 1)]}`}
        >
          {v === "" ? "\u00a0" : v}
        </span>
      ))}
    </div>
  );
}

function AvatarCell({ values }: { values: string[] }) {
  const n = values.length;
  const img = values[0] ?? "";
  let name = "";
  let sub = "";
  let status = "";
  if (n >= 5) {
    const f = values[1] ?? "";
    const l = values[2] ?? "";
    if (f !== "" && l !== "") {
      name = `${f} ${l}`;
    } else if (f !== "") {
      name = f;
    } else {
      name = l;
    }
    if (n > 3) sub = values[3] ?? "";
    if (n > 4) status = values[4] ?? "";
  } else {
    if (n > 1) name = values[1] ?? "";
    if (n > 2) sub = values[2] ?? "";
    if (n > 3) status = values[3] ?? "";
  }
  const accent = statusAccent(status);
  let ring = "";
  if (accent !== "") ring = `ring-2 ring-${accent}`;
  let statusCls = "text-overlay0";
  if (accent !== "") statusCls = `text-${accent}`;
  let initial = "";
  if (img === "" && name !== "") {
    initial = Array.from(name)[0] ?? "";
  }
  return (
    <div className="flex items-center gap-2">
      {img !== "" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={img}
          alt=""
          loading="lazy"
          className={`h-10 w-10 rounded-full object-cover shrink-0 ${ring}`}
        />
      ) : (
        <span
          className={`h-10 w-10 rounded-full shrink-0 inline-flex items-center justify-center text-sm font-semibold bg-surface1 text-subtext0 ${ring}`}
        >
          {initial === "" ? "?" : initial}
        </span>
      )}
      <div className="flex flex-col leading-tight min-w-0">
        <span className="text-sm font-medium text-gray-900 dark:text-gray-100">
          {name === "" ? "\u00a0" : name}
        </span>
        {n > 2 && (
          <span className="text-xs text-gray-500 dark:text-gray-400">
            {sub === "" ? "\u00a0" : sub}
          </span>
        )}
        {n > 3 && (
          <span className={`text-[10px] font-semibold uppercase tracking-wide ${statusCls}`}>
            {status === "" ? "\u00a0" : status}
          </span>
        )}
      </div>
    </div>
  );
}

function ActivityCell({ values }: { values: string[] }) {
  const created = values[0] ?? "";
  const updated = values[1] ?? "";
  const deleted = values[2] ?? "";
  const wrote =
    created !== "" ||
    (updated !== "" && updated !== created) ||
    deleted !== "";
  return (
    <div className="flex flex-col leading-tight text-xs">
      {created !== "" && (
        <span className="text-overlay0">
          Joined <span className="text-text font-medium">{mdDateHuman(created)}</span>
        </span>
      )}
      {updated !== "" && updated !== created && (
        <span className="text-overlay0">
          Edited <span className="text-subtext0">{mdDateHuman(updated)}</span>
        </span>
      )}
      {deleted !== "" && (
        <span className="text-red font-semibold">
          DELETED <span className="font-normal">{mdDateHuman(deleted)}</span>
        </span>
      )}
      {!wrote && <>&nbsp;</>}
    </div>
  );
}

// One labelled control (or one composite group) in a form. `subWrap` adds
// the wrapper div the master create form puts around each stacked input;
// the edit rows and child rows render label+control back to back.
function MdFormGroup({
  field,
  data,
  formId,
  options,
  fkMap,
  labelClass,
  wrapClass,
  subWrap,
  inputClass,
  tr,
}: {
  field: MdField;
  data?: Record<string, string>;
  formId?: string;
  options?: MdOption[];
  fkMap?: Map<string, MdOption[]>;
  labelClass: string;
  wrapClass: string;
  subWrap: boolean;
  inputClass: string;
  tr?: Tr;
}) {
  if (mdHas(field.flags, MdCol.COMPUTED)) return null;
  if (field.sub !== undefined && field.sub.length > 0) {
    return (
      <div className={wrapClass}>
        {field.sub.map((s) => (
          <SubFieldControl
            key={s.name}
            field={s}
            value={data === undefined ? undefined : data[s.name]}
            formId={formId}
            fkMap={fkMap}
            labelClass={labelClass}
            subWrap={subWrap}
            inputClass={inputClass}
            tr={tr}
          />
        ))}
      </div>
    );
  }
  let opts = options;
  if (opts === undefined && fkMap !== undefined) opts = fkMap.get(field.name);
  return (
    <div className={wrapClass}>
      <label className={labelClass}>{formLabel(field, tr)}</label>
      <MdFieldControl
        field={field}
        value={data === undefined ? undefined : data[field.name]}
        formId={formId}
        options={opts}
        className={inputClass}
      />
    </div>
  );
}

function hasSub(f: MdField): boolean {
  if (f.sub === undefined) return false;
  return f.sub.length > 0;
}

// One composite sub control: its label plus its own input.
function SubFieldControl({
  field,
  value,
  formId,
  fkMap,
  labelClass,
  subWrap,
  inputClass,
  tr,
}: {
  field: MdField;
  value?: string;
  formId?: string;
  fkMap?: Map<string, MdOption[]>;
  labelClass: string;
  subWrap: boolean;
  inputClass: string;
  tr?: Tr;
}) {
  const body = (
    <>
      <label className={labelClass}>{formLabel(field, tr)}</label>
      <MdFieldControl
        field={field}
        value={value}
        formId={formId}
        options={fkMap === undefined ? undefined : fkMap.get(field.name)}
        className={inputClass}
      />
    </>
  );
  if (subWrap) return <div>{body}</div>;
  return <>{body}</>;
}

function formLabel(field: MdField, tr?: Tr): string {
  if (tr === undefined) return field.label;
  return tr(field.label, field.label);
}

// webc's COL_TYPE_FK_SELECT option list: the live parents, plus a selected
// escape option when the stored id is outside the list (md_opt_has_id's
// fallback — a soft-deleted parent keeps its label instead of a raw id).
function FkSelect({
  name,
  options,
  nullable,
  required,
  value,
  formId,
  ariaLabel,
  className,
  fuzzySelect,
  fallbackLabel,
}: {
  name: string;
  options: MdOption[];
  nullable?: boolean;
  required?: boolean;
  value?: string;
  formId?: string;
  ariaLabel?: string;
  className: string;
  fuzzySelect?: boolean;
  fallbackLabel?: (id: string) => string;
}) {
  const outside =
    value !== undefined &&
    value !== "" &&
    !options.some((o) => o.id === value) &&
    fallbackLabel !== undefined;
  return (
    <select
      name={name}
      form={formId}
      required={required}
      defaultValue={value}
      aria-label={ariaLabel}
      data-md-fuzzy={fuzzySelect ? "input-select" : undefined}
      data-md-fuzzy-select={fuzzySelect ? "1" : undefined}
      className={className}
    >
      {nullable === true && <option value="">None</option>}
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
      {outside && <option value={value}>{fallbackLabel(value)}</option>}
    </select>
  );
}

// ---- search row ----------------------------------------------------------

type QueryState = {
  terms: MdSearchTerm[];
  qText: string; // legacy ?q, capped at 100 (serve_master_child)
  scopedCol: string; // matching ?qcol, else "" (no legacy scope)
};

function buildQueryState(config: MdConfig, sp: Query): QueryState {
  const terms = mdBuildSearch(sp, config);
  const raw = firstOf(sp, "q") ?? "";
  const qText = raw.length > 100 ? raw.slice(0, 100) : raw;
  const qcol = firstOf(sp, "qcol") ?? "";
  const found = mdDisplayCols(config).find((c) => !c.sub && c.name === qcol);
  let scoped = "";
  if (raw.length > 0 && found !== undefined) scoped = mdBoxKey(found);
  return { terms, qText, scopedCol: scoped };
}

// md_child_query_row.h.tt: one search box per display column posting into
// the empty #md-query-form anchor, plus the submit + clear buttons.
// FK columns get a <select> whose option VALUES are labels (webc's search
// compares the label, so a picked label is what the server must LIKE);
// INPUT_SELECT columns get a datalist-backed input.
function QueryRow({
  config,
  sp,
  qText,
  scopedCol,
  searchActive,
  tr,
}: {
  config: MdConfig;
  sp: Query;
  qText: string;
  scopedCol: string;
  searchActive: boolean;
  tr: Tr;
}) {
  return (
    <tr className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900">
      <td className="pl-3 py-1">0</td>
      {mdDisplayCols(config).map((col) => {
        const boxKey = mdBoxKey(col);
        const box = firstOf(sp, `q_${boxKey}`);
        let shown = "";
        if (box !== null && box.length > 0) {
          shown = box;
        } else if (scopedCol === boxKey) {
          shown = qText;
        }
        return (
          <td key={boxKey} className="pl-3 py-1">
            <QueryBox col={col} boxKey={boxKey} shown={shown} tr={tr} />
          </td>
        );
      })}
      <td className="px-3">
        <div className="flex items-center gap-1 justify-end">
          <button
            type="submit"
            form="md-query-form"
            title={tr("Search", "Search")}
            aria-label={tr("Search", "Search")}
            className="shrink-0 text-gray-500 hover:text-gray-900 dark:hover:text-white"
          >
            <IconSearch />
          </button>
          {searchActive && (
            <a
              href={config.path}
              title="Clear the search"
              className="shrink-0 px-1 text-lg text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
            >
              &#10005;
            </a>
          )}
        </div>
      </td>
    </tr>
  );
}

const QUERY_BOX_CLS =
  "w-full px-1 py-1.5 text-sm border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-800 dark:text-white";

function QueryBox({
  col,
  boxKey,
  shown,
  tr,
}: {
  col: MdField;
  boxKey: string;
  shown: string;
  tr: Tr;
}) {
  if (col.fk !== undefined && !mdHas(col.flags, MdCol.FK_CASCADE)) {
    const options = masterFkOptions(col);
    return (
      <select
        name={`q_${boxKey}`}
        form="md-query-form"
        data-md-qbox=""
        defaultValue={shown}
        aria-label={`Filter ${col.label}`}
        className={QUERY_BOX_CLS}
      >
        <option value="">{col.label}</option>
        {options.map((o) => (
          <option key={o.id} value={o.label}>
            {o.label}
          </option>
        ))}
      </select>
    );
  }
  if (mdKind(col.flags) === MdCol.INPUT_SELECT) {
    return (
      <input
        type="search"
        name={`q_${boxKey}`}
        form="md-query-form"
        data-md-qbox=""
        list={`qdl_${col.name}`}
        data-md-fuzzy="input-select"
        autoComplete="off"
        defaultValue={shown}
        placeholder={tr(col.label, col.label)}
        aria-label={`${tr("Search", "Search")} ${tr(col.label, col.label)}`}
        className={QUERY_BOX_CLS}
      />
    );
  }
  return (
    <input
      type="search"
      name={`q_${boxKey}`}
      form="md-query-form"
      data-md-qbox=""
      defaultValue={shown}
      placeholder={queryPlaceholder(col, tr)}
      aria-label={`${tr("Search", "Search")} ${tr(col.label, col.label)}`}
      className={QUERY_BOX_CLS}
    />
  );
}

// The composite box is labelled after its first part (md_cell_part_label),
// every other box after its own label.
function queryPlaceholder(col: MdField, tr: Tr): string {
  if (col.sub !== undefined && col.sub.length > 1) {
    const first = col.sub[0].label;
    return tr(first, first);
  }
  return tr(col.label, col.label);
}

// ---- master rows ---------------------------------------------------------

function loadFkOptions(fields: MdField[]): Map<string, MdOption[]> {
  const map = new Map<string, MdOption[]>();
  for (const f of mdLeafFields(fields)) {
    // Cascade leaves ship only their stored value (webc's lazy village
    // half); loading all 14,858 villages per form is what blew the page up.
    if (f.fk && !mdHas(f.flags, MdCol.FK_CASCADE)) map.set(f.name, masterFkOptions(f));
  }
  return map;
}

// Suggestion lists for the create helper pane, keyed by leaf field name.
// Mirrors md_col_load_options: choices -> live FK options -> DISTINCT
// values for a plain INPUT_SELECT column (capped at 200).
function buildHelperOptions(
  config: MdConfig,
  fkOptions: Map<string, MdOption[]>,
): Map<string, MdOption[]> {
  const map = new Map<string, MdOption[]>();
  for (const f of config.fields) {
    const leaves = f.sub !== undefined && f.sub.length > 0 ? f.sub : [f];
    for (const leaf of leaves) {
      if (mdHas(leaf.flags, MdCol.COMPUTED)) continue;
      let opts: MdOption[] = [];
      if (leaf.choices !== undefined) {
        opts = leaf.choices.map((c) =>
          typeof c === "string"
            ? { id: c, label: c }
            : { id: c.value, label: c.label },
        );
      } else if (leaf.fk !== undefined) {
        // webc md_col_load_options returns early for FK_CASCADE FK_SELECT
        // leaves (only the lazily fetched geo chain ships); only an
        // INPUT_SELECT cascade still loads its FK suggestions.
        if (
          mdHas(leaf.flags, MdCol.FK_CASCADE) &&
          mdKind(leaf.flags) !== MdCol.INPUT_SELECT
        ) {
          opts = [];
        } else {
          opts =
            fkOptions.get(leaf.name) ??
            mdFieldOptions(leaf, config.table, config.softDelete);
        }
      } else if (mdKind(leaf.flags) === MdCol.INPUT_SELECT) {
        opts = mdFieldOptions(leaf, config.table, config.softDelete);
      }
      map.set(leaf.name, opts);
    }
  }
  return map;
}

// Shared <datalist> registry for every INPUT_SELECT leaf on the page:
// master + composite sub-columns + child columns. MdFuzzy.js warms these
// into its cache and strips the native list= attribute after init.
function buildDatalists(config: MdConfig): { id: string; options: MdOption[] }[] {
  const seen = new Set<string>();
  const out: { id: string; options: MdOption[] }[] = [];
  function walk(fields: MdField[], table: string, softDelete: boolean) {
    for (const f of fields) {
      const leaves = f.sub !== undefined && f.sub.length > 0 ? f.sub : [f];
      for (const leaf of leaves) {
        if (mdKind(leaf.flags) !== MdCol.INPUT_SELECT || !leaf.name) continue;
        if (seen.has(leaf.name)) continue;
        seen.add(leaf.name);
        out.push({
          id: `qdl_${leaf.name}`,
          options: mdFieldOptions(leaf, table, softDelete),
        });
      }
    }
  }
  walk(config.fields, config.table, config.softDelete);
  for (const child of config.children) {
    walk(child.columns, child.table, child.softDelete);
  }
  return out;
}

// One field wrapper in the create overlay: label + required badge + widget.
function CreateFormField({
  field,
  formId,
  options,
  tr,
}: {
  field: MdField;
  formId: string;
  options?: MdOption[];
  tr: Tr;
}) {
  if (mdHas(field.flags, MdCol.COMPUTED)) return null;
  const required = mdHas(field.flags, MdCol.REQUIRED);
  return (
    <div className="flex flex-col gap-1" data-md-field={field.name}>
      <div className="flex items-center justify-between gap-2">
        <label className="block text-xs cat:text-gray-600">
          {formLabel(field, tr)}
        </label>
        <span
          className="text-[10px] uppercase tracking-wide px-1 py-0.5 border cat:border-gray-300 cat:bg-gray-200 cat:text-gray-600"
          data-md-field-required={required ? "1" : "0"}
        >
          {required ? "Required" : "Optional"}
        </span>
      </div>
      <MdFieldControl
        field={field}
        formId={formId}
        options={options}
        className={CREATE_INPUT}
      />
    </div>
  );
}

function MasterRow({
  config,
  row,
  index,
  showDeleted,
  tr,
  fkOptions,
}: {
  config: MdConfig;
  row: MdRow;
  index: number;
  showDeleted: boolean;
  tr: Tr;
  fkOptions: Map<string, MdOption[]>;
}) {
  const display = mdDisplayCols(config);
  const colSpan = display.length + 2;
  const editable = !config.readOnly && !config.createOnly;
  const editFormId = `md-m-${config.table}-${row.id}`;
  const rowCls = showDeleted
    ? "hover:bg-red-100 dark:hover:bg-red-800 bg-red-50 dark:bg-red-900"
    : "hover:bg-gray-100 dark:hover:bg-gray-700";

  return (
    <>
      <tr className={rowCls} data-row-id={row.id}>
        <td data-label="№" className="pl-3 py-1 text-gray-700 dark:text-gray-200 align-top">{index}</td>
        {display.map((c) => (
          <td key={c.name} data-label={tr(c.label, c.label)} className="pl-3 py-1 text-gray-700 dark:text-gray-200">
            <MdCell field={c} row={row} fkOptions={fkOptions} />
          </td>
        ))}
        <td data-label="Actions" className="pl-3 py-1 whitespace-nowrap">
          <div className="flex items-center gap-1">
            {editable && config.softDelete && showDeleted ? (
              <form
                method="POST"
                action={`${config.crudPath}/${row.id}/restore?redirect=${config.path}?deleted=1`}
                data-md-kind="master"
                data-md-scope={config.table}
                data-md-op="restore"
                data-md-master={row.id}
                data-md-target={row.id}
                className="inline"
              >
                <button
                  type="submit"
                  title={tr("Restore", "Restore")}
                  aria-label={tr("Restore", "Restore")}
                  className="p-1 text-green-600 hover:bg-green-100 dark:hover:bg-green-900/40"
                >
                  <IconRestore />
                </button>
              </form>
            ) : (
              <>
                {editable && (
                  <button
                    type="button"
                    className="master-edit-btn p-1 text-amber-600 hover:bg-amber-100 dark:hover:bg-amber-900/30"
                    title={tr("Edit", "Edit")}
                    aria-label={tr("Edit", "Edit")}
                    data-master-id={row.id}
                  >
                    <IconEdit />
                  </button>
                )}
                {config.children.length > 0 && (
                  <button
                    type="button"
                    className="expand-btn p-1 text-sm hover:bg-indigo-900/30 text-indigo-600"
                    data-master-id={row.id}
                    aria-expanded="false"
                  >
                    <IconEye />
                  </button>
                )}
                {editable && (
                  <form
                    method="POST"
                    action={`${config.crudPath}/${row.id}/delete?redirect=${config.path}`}
                    data-md-kind="master"
                    data-md-scope={config.table}
                    data-md-op="delete"
                    data-md-master={row.id}
                    data-md-target={row.id}
                    className="inline"
                  >
                    <button
                      type="submit"
                      title={tr("Delete", "Delete")}
                      aria-label={tr("Delete", "Delete")}
                      className="p-1 text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30"
                    >
                      <IconTrash />
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </td>
      </tr>

      {editable && (
        <tr className="md-master-edit-row hidden">
          <td colSpan={colSpan} className="pl-3 py-1 bg-amber-50 dark:bg-gray-900">
            <form
              id={editFormId}
              method="POST"
              action={`${config.crudPath}/${row.id}/update?redirect=${config.path}`}
              data-md-kind="master"
              data-md-scope={config.table}
              data-md-op="update"
              data-md-master={row.id}
              data-md-target={row.id}
              className="flex flex-wrap gap-3 items-end"
            >
              {config.fields.map((f) => (
                <MdFormGroup
                  key={f.name}
                  field={f}
                  data={row.data}
                  formId={editFormId}
                  fkMap={fkOptions}
                  labelClass="text-sm text-gray-500 dark:text-gray-400"
                  wrapClass="flex flex-col gap-1 min-w-35"
                  subWrap={false}
                  inputClass={INPUT_SM_FLEX}
                />
              ))}
              <button
                type="submit"
                title="Confirm"
                aria-label="Confirm"
                className="p-1 text-green-600 hover:bg-green-100 dark:hover:bg-green-900/40"
              >
                <IconCheck />
              </button>
              <button
                type="button"
                className="md-discard p-1 text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700"
                title="Discard"
                aria-label="Discard"
              >
                <IconX />
              </button>
            </form>
          </td>
        </tr>
      )}

      {/* Rendered for EVERY master row (master_child.h.tt line 604) — only
          the expand button is children-gated, so a child-less page still
          carries the empty panel row. */}
      <tr className="detail-panel-row" data-master-id={row.id} style={{ display: "none" }}>
        <td colSpan={colSpan} className="px-0 py-0">
          <div className="detail-panel bg-gray-50 dark:bg-gray-900 border-t border-gray-200 dark:border-gray-700">
            <div className="flex border-b border-gray-200 dark:border-gray-700 flex-wrap">
              {config.children.map((c, ti) => (
                <button
                  key={c.table}
                  type="button"
                  className={
                    "tab-btn px-3 py-1.5 text-sm font-medium " +
                    (ti === 0
                      ? "text-indigo-600 dark:text-indigo-400 border-b-2 border-indigo-600 dark:border-indigo-400"
                      : "cat:text-gray-500 cat:hover:text-gray-700")
                  }
                  data-tab={c.table}
                  data-fk={c.fkColumn}
                >
                  {/* webc renders the tab button's title raw (only the
                      tab header runs it through tr()). */}
                  {c.title}
                  {c.fkColumn !== "" && (
                    <span
                      className={
                        "md-child-rel ml-1.5 " + (ti !== 0 ? "hidden" : "")
                      }
                      data-md-field={c.fkColumn}
                    >
                      {c.title}: {row.id}
                    </span>
                  )}
                </button>
              ))}
              {!config.readOnly && !showDeleted &&
                config.children.map((c, ti) => (
                  <button
                    key={`add-${c.table}`}
                    type="button"
                    title="Add"
                    aria-label="Add"
                    data-tab={c.table}
                    className={
                      "add-child-btn ml-auto flex items-center gap-1 p-1 text-xs text-indigo-600 dark:text-indigo-400 hover:bg-indigo-50 dark:hover:bg-indigo-900/40 " +
                      (ti !== 0 ? "hidden" : "")
                    }
                  >
                    <IconPlus />
                  </button>
                ))}
            </div>
            {config.children.map((c, ti) => (
              <ChildTabShell
                key={c.table}
                child={c}
                masterId={row.id}
                first={ti === 0}
                tr={tr}
              />
            ))}
          </div>
        </td>
      </tr>
    </>
  );
}

// ---- child tabs ----------------------------------------------------------

function ChildTabHead({ child, tr }: { child: MdChild; tr: Tr }) {
  return (
    <thead className="bg-slate-100 dark:bg-slate-900 dark:text-white text-slate-800">
      <tr className="border-b border-gray-200 dark:border-gray-700">
        {child.columns.map((c) => (
          <th
            key={c.name}
            className="px-3 py-1.5 font-medium text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
          >
            {tr(c.label, c.label)}
          </th>
        ))}
        <th className="px-3 py-1.5 font-medium text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 w-20">
          Actions
        </th>
      </tr>
    </thead>
  );
}

// The pre-load shell: head + an empty id'd tbody. mdTabLoad() swaps the
// whole node for the fetched tab-content on first open.
function ChildTabShell({
  child,
  masterId,
  first,
  tr,
}: {
  child: MdChild;
  masterId: string;
  first: boolean;
  tr: Tr;
}) {
  return (
    <div
      className={first ? "tab-content" : "tab-content hidden"}
      data-tab={child.table}
      data-master-id={masterId}
    >
      <table className="w-full text-left border-collapse text-sm child-table">
        <ChildTabHead child={child} tr={tr} />
        <tbody id={`mc-tbody-${child.table}-${masterId}`}></tbody>
      </table>
    </div>
  );
}

// The scoped parent select + the form-only id-code input, stacked above
// Confirm/Discard in the row's Actions cell (they post into the hidden
// form via the form= attribute). Both are the slice-6 fix for webc's
// wrong-parent query fk / missing required code key.
function ChildRowExtras({
  child,
  formId,
  codeValue,
  fkValue,
  fkOptions,
  className,
}: {
  child: MdChild;
  formId: string;
  codeValue?: string;
  fkValue?: string;
  fkOptions: MdOption[];
  className: string;
}) {
  const childWrite = mdChildWrite(child);
  if (!childWrite) return null;
  return (
    <>
      {child.codeField !== null && (
        <input
          form={formId}
          name={child.codeField.name}
          type="text"
          required={mdHas(child.codeField.flags, MdCol.REQUIRED)}
          defaultValue={codeValue}
          placeholder={child.codeField.label}
          aria-label={child.codeField.label}
          className={className}
        />
      )}
      <FkSelect
        name={child.fkColumn}
        options={fkOptions}
        required
        value={fkValue}
        formId={formId}
        ariaLabel={child.fkLabel}
        className={className}
        fallbackLabel={(id) => childFkFallbackLabel(child, id)}
      />
    </>
  );
}

// One child form cell: computed columns stay empty, composites stack their
// labelled parts, plain columns are the bare input (md_child_add_row /
// md_child_rows).
function ChildFieldCell({
  field,
  formId,
  data,
  fkMap,
}: {
  field: MdField;
  formId: string;
  data?: Record<string, string>;
  fkMap?: Map<string, MdOption[]>;
}) {
  if (mdHas(field.flags, MdCol.COMPUTED)) return null;
  if (hasSub(field)) {
    return (
      <div className="flex flex-col gap-1">
        {field.sub?.map((s) => (
          <SubFieldControl
            key={s.name}
            field={s}
            value={data === undefined ? undefined : data[s.name]}
            formId={formId}
            fkMap={fkMap}
            labelClass="block text-xs text-gray-500 dark:text-gray-400"
            subWrap={false}
            inputClass={INPUT_SM}
          />
        ))}
      </div>
    );
  }
  return (
    <MdFieldControl
      field={field}
      value={data === undefined ? undefined : data[field.name]}
      formId={formId}
      options={fkMap === undefined ? undefined : fkMap.get(field.name)}
      className={INPUT_SM}
    />
  );
}

// md_child_add_row.h.tt — hidden until the tab's + button is pressed.
// (No tr() here: webc's plain-input branch carries no labels.)
function ChildAddRow({
  child,
  masterId,
  fkOptions,
  displayFk,
}: {
  child: MdChild;
  masterId: string;
  fkOptions: MdOption[];
  displayFk: Map<string, MdOption[]>;
}) {
  const formId = `mdf-a-${child.table}-${masterId}`;
  return (
    <tr className="md-add-row hidden">
      {child.columns.map((c) => (
        <td key={c.name} data-label={c.label} className="p-1">
          <ChildFieldCell field={c} formId={formId} fkMap={displayFk} />
        </td>
      ))}
      <td data-label="Actions" className="p-1">
        <div className="flex flex-col gap-1 items-start">
          <ChildRowExtras
            child={child}
            formId={formId}
            fkOptions={fkOptions}
            className={INPUT_SM}
          />
          <button
            type="submit"
            form={formId}
            title="Confirm"
            aria-label="Confirm"
            className="p-1 text-green-600 hover:bg-green-100 dark:hover:bg-green-900/40"
          >
            <IconCheck />
          </button>
          <button
            type="button"
            className="md-discard p-1 text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700"
            title="Discard"
            aria-label="Discard"
          >
            <IconX />
          </button>
        </div>
      </td>
    </tr>
  );
}

// md_child_rows.h.tt — the display row, its paired per-td edit row, and
// the hidden update form (kept inside the edit row's Actions cell so the
// markup stays valid HTML; webc emits it as a tbody sibling, which the
// parser may re-parent — ListExpandSwitcher's tr.querySelector('form')
// discard contract still holds either way).
function ChildRowPair({
  config,
  child,
  masterId,
  row,
  showDeleted,
  fkOptions,
  displayFk,
}: {
  config: MdConfig;
  child: MdChild;
  masterId: string;
  row: MdRow;
  showDeleted: boolean;
  fkOptions: MdOption[];
  displayFk: Map<string, MdOption[]>;
}) {
  const formId = `mdf-e-${child.table}-${row.id}`;
  const rowCls = showDeleted
    ? "md-row hover:bg-red-100 dark:hover:bg-red-800 bg-red-50 dark:bg-red-900"
    : "md-row hover:bg-gray-100 dark:hover:bg-gray-700";
  return (
    <>
      <tr className={rowCls} data-row-id={row.id}>
        {child.columns.map((c) => (
          <td key={c.name} data-label={c.label} className="pl-3 py-1 text-sm text-gray-700 dark:text-gray-200">
            <MdCell field={c} row={row} fkOptions={displayFk} />
          </td>
        ))}
        <td data-label="Actions" className="p-1 whitespace-nowrap">
          <div className="flex gap-1 items-center">
            {child.softDelete && showDeleted ? (
              <form
                method="POST"
                action={`${child.crudPath}/${row.id}/restore?redirect=${config.path}?deleted=1`}
                data-md-kind="child"
                data-md-scope={child.table}
                data-md-op="restore"
                data-md-master={masterId}
                data-md-target={row.id}
                className="inline"
              >
                <button
                  type="submit"
                  title="Restore"
                  aria-label="Restore"
                  className="p-1 text-green-600 hover:bg-green-100 dark:hover:bg-green-900/40"
                >
                  <IconRestore />
                </button>
              </form>
            ) : (
              <>
                {!config.readOnly && !child.noDelete && (
                  <button
                    type="button"
                    className="child-edit-btn p-1 text-amber-600 hover:bg-amber-100 dark:hover:bg-amber-900/40"
                    title="Edit"
                    aria-label="Edit"
                  >
                    <IconEdit />
                  </button>
                )}
                {!config.readOnly && !child.noDelete && (
                  <form
                    method="POST"
                    action={`${child.crudPath}/${row.id}/delete?redirect=${config.path}`}
                    data-md-kind="child"
                    data-md-scope={child.table}
                    data-md-op="delete"
                    data-md-master={masterId}
                    data-md-target={row.id}
                    className="inline"
                  >
                    <button
                      type="submit"
                      title="Delete"
                      aria-label="Delete"
                      className="p-1 text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30"
                    >
                      <IconTrash />
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        </td>
      </tr>

      <tr className="md-edit-row hidden">
        {child.columns.map((c) => (
          <td key={c.name} data-label={c.label} className="p-1">
            <ChildFieldCell
              field={c}
              formId={formId}
              data={row.data}
              fkMap={displayFk}
            />
          </td>
        ))}
        <td data-label="Actions" className="p-1">
          <div className="flex flex-col gap-1 items-start">
            <ChildRowExtras
              child={child}
              formId={formId}
              codeValue={
                child.codeField ? row.data[child.codeField.name] : undefined
              }
              fkValue={row.data[child.fkColumn]}
              fkOptions={fkOptions}
              className={INPUT_SM}
            />
            <button
              type="submit"
              form={formId}
              title="Confirm"
              aria-label="Confirm"
              className="p-1 text-green-600 hover:bg-green-100 dark:hover:bg-green-900/40"
            >
              <IconCheck />
            </button>
            <button
              type="button"
              className="md-discard p-1 text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700"
              title="Discard"
              aria-label="Discard"
            >
              <IconX />
            </button>
          </div>
        </td>
      </tr>

      <form
        id={formId}
        method="POST"
        action={`${child.crudPath}/${row.id}/update?redirect=${config.path}`}
        encType="multipart/form-data"
        data-md-kind="child"
        data-md-scope={child.table}
        data-md-op="update"
        data-md-master={masterId}
        data-md-target={row.id}
        className="hidden"
      />
    </>
  );
}

// md_child_tab.h.tt — the whole tab. Serves both the SSR lazy shell's
// loaded state and the ?child=&master=&fragment=1 response mdTabLoad()
// inserts (that response always arrives active, so no hidden class).
function ChildTab({
  config,
  child,
  masterId,
  sp,
  showDeleted,
  rawSearch,
  tr,
}: {
  config: MdConfig;
  child: MdChild;
  masterId: string;
  sp: Query;
  showDeleted: boolean;
  rawSearch: string;
  tr: Tr;
}) {
  const info = childInfo(sp, child);
  pageInfoFinish(info, childCount(child, masterId, showDeleted));
  const rows = loadChildRows(child, masterId, info, showDeleted);
  const childWrite = mdChildWrite(child);
  const fkOptions = childWrite ? childFkOptions(child, masterId) : [];
  const displayFk = loadFkOptions(child.columns);
  const container = `mc-tbody-${child.table}-${masterId}`;
  const addFormId = `mdf-a-${child.table}-${masterId}`;

  return (
    <div className="tab-content" data-tab={child.table} data-master-id={masterId}>
      <table className="w-full text-left border-collapse text-sm child-table">
        <ChildTabHead child={child} tr={tr} />
        <tbody id={container}>
          <ChildAddRow
            child={child}
            masterId={masterId}
            fkOptions={fkOptions}
            displayFk={displayFk}
          />
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={child.columns.length + 1}
                className="px-3 py-1.5 text-sm text-gray-400 text-center"
              >
                No records
              </td>
            </tr>
          ) : (
            rows.map((row) => (
              <ChildRowPair
                key={row.id}
                config={config}
                child={child}
                masterId={masterId}
                row={row}
                showDeleted={showDeleted}
                fkOptions={fkOptions}
                displayFk={displayFk}
              />
            ))
          )}
        </tbody>
      </table>

      <Pagination
        info={info}
        base={config.path}
        container={container}
        rawSearch={rawSearch}
      />

      {/* webc's action carries ?<fk>=<master>; the body FK select wins
          (SERVE_EXTRACT_OPT_FIELDS is body-first), so the query param is
          dropped — posting it is what sent the wrong parent. */}
      <form
        id={addFormId}
        method="POST"
        action={`${child.crudPath}/create?redirect=${config.path}`}
        encType="multipart/form-data"
        data-md-kind="child"
        data-md-scope={child.table}
        data-md-op="create"
        data-md-master={masterId}
        className="hidden"
      />

      {info.total > 0 && (
        <div className="px-3 py-1 text-xs text-gray-500 dark:text-gray-400">
          {info.total} record(s)
        </div>
      )}
    </div>
  );
}

// ---- page branches -------------------------------------------------------

async function MasterFragment({
  config,
  sp,
}: {
  config: MdConfig;
  sp: Query;
}) {
  const jar = await cookies();
  const rawSearch = (await headers()).get("x-search") ?? "";
  const showDeleted = config.softDelete && firstOf(sp, "deleted") === "1";
  const { terms } = buildQueryState(config, sp);
  const info = mdMasterInfo(
    sp,
    jar.get(PER_COOKIE)?.value,
    config,
    showDeleted,
    terms,
  );
  const rows = mdLoadMasters(config, info, showDeleted, terms);
  const { tr } = await getI18n();
  const fkOptions = loadFkOptions(config.fields);
  const display = mdDisplayCols(config);

  return (
    <div id="pg-frag">
      <table data-pg-rows="mc-tbody">
        <tbody id="mc-tbody">
          {rows.length === 0 ? (
            <tr>
              <td
                colSpan={display.length + 2}
                className="pl-3 py-1.5 text-sm text-gray-500 dark:text-gray-400 text-center"
              >
                {tr("No", "No")} {tr(config.title, config.title)} {tr("yet.", "yet.")}
              </td>
            </tr>
          ) : (
            rows.map((row, ri) => (
              <MasterRow
                key={row.id}
                config={config}
                row={row}
                index={info.offset + ri + 1}
                showDeleted={showDeleted}
                tr={tr}
                fkOptions={fkOptions}
              />
            ))
          )}
        </tbody>
      </table>
      <Pagination info={info} base={config.path} container="mc-tbody" rawSearch={rawSearch} />
    </div>
  );
}

async function ChildTabFragment({
  config,
  child,
  masterId,
  sp,
}: {
  config: MdConfig;
  child: MdChild;
  masterId: string;
  sp: Query;
}) {
  const rawSearch = (await headers()).get("x-search") ?? "";
  const showDeleted = config.softDelete && firstOf(sp, "deleted") === "1";
  const { tr } = await getI18n();
  return (
    <ChildTab
      config={config}
      child={child}
      masterId={masterId}
      sp={sp}
      showDeleted={showDeleted}
      rawSearch={rawSearch}
      tr={tr}
    />
  );
}

async function MasterFullPage({
  config,
  sp,
  toolbar,
}: {
  config: MdConfig;
  sp: Query;
  toolbar?: ReactNode;
}) {
  const jar = await cookies();
  const rawSearch = (await headers()).get("x-search") ?? "";
  const showDeleted = config.softDelete && firstOf(sp, "deleted") === "1";
  const { terms, qText, scopedCol } = buildQueryState(config, sp);
  const info = mdMasterInfo(
    sp,
    jar.get(PER_COOKIE)?.value,
    config,
    showDeleted,
    terms,
  );
  const trashTotal = config.softDelete ? mdCount(config, true, []) : 0;
  const rows = mdLoadMasters(config, info, showDeleted, terms);
  const { tr } = await getI18n();
  const fkOptions = loadFkOptions(config.fields);
  const display = mdDisplayCols(config);
  const searchActive = mdSearchOn(terms);

  const helperOptions = buildHelperOptions(config, fkOptions);
  const datalists = buildDatalists(config);
  const createFields = config.fields;

  return (
    <AdminChrome title={config.title}>
      <div id="mc-root" className="max-w-full mx-auto">
        {datalists.map((dl) => (
          <datalist key={dl.id} id={dl.id}>
            {dl.options.map((o, oi) => (
              <option key={`${dl.id}-${oi}-${o.id}`} value={o.label}></option>
            ))}
          </datalist>
        ))}
        <div className="relative mb-2 flex flex-wrap items-center gap-2 text-sm">
          {config.softDelete && (
            <div className="inline-flex border cat:border-gray-300 divide-x cat:divide-gray-300">
              {!config.noLive && (
                <a
                  href={config.path}
                  title="Plain list of live rows"
                  className={
                    "px-2 py-1.5 font-medium " +
                    (showDeleted
                      ? "cat:text-gray-600 cat:hover:text-gray-700 cat:hover:bg-gray-300"
                      : "cat:bg-blue cat:text-gray-50")
                  }
                >
                  Live
                </a>
              )}
              <a
                href={`${config.path}?deleted=1`}
                title="Soft-deleted rows - restore or leave them here"
                className={
                  "px-2 py-1.5 font-medium " +
                  (showDeleted
                    ? "cat:bg-red cat:text-gray-50"
                    : "cat:text-gray-600 cat:hover:text-gray-700 cat:hover:bg-gray-300")
                }
              >
                Trash (<span data-trash-total="">{trashTotal}</span>)
              </a>
            </div>
          )}
          {!config.readOnly && config.noCreate !== true && !showDeleted && (
            <details className="md-create-shell" data-md-create-card="">
              <summary
                className="md-create-toggle p-1 inline-flex items-center gap-1 border cat:border-gray-300 cat:bg-gray-100 cat:text-gray-700 cat:hover:bg-gray-300 cursor-pointer font-medium"
                role="button"
                data-md-create-toggle=""
                aria-haspopup="dialog"
                aria-expanded="false"
                aria-controls={`md-create-dialog-${config.table}`}
                aria-label={tr("Open create form", "Open create form")}
              >
                <span aria-hidden="true">+</span>
                <span>{tr("Add", "Add")} {tr(config.title, config.title)}</span>
              </summary>
              <form
                method="POST"
                action={`${config.crudPath}/create?redirect=${config.path}`}
                encType="multipart/form-data"
                data-md-kind="master"
                data-md-scope={config.table}
                data-md-op="create"
                data-md-create-form="1"
                id={`md-create-dialog-${config.table}`}
                role="dialog"
                aria-modal="true"
                aria-labelledby={`md-create-title-${config.table}`}
                tabIndex={-1}
                className="md-create-dialog flex flex-col overflow-hidden"
              >
                <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b cat:border-gray-300 cat:bg-gray-200">
                  <h3
                    id={`md-create-title-${config.table}`}
                    className="text-sm font-semibold cat:text-gray-700"
                  >
                    {tr("Add", "Add")} {tr(config.title, config.title)}
                  </h3>
                  <button
                    type="button"
                    data-md-create-minimize=""
                    title={tr("Minimize", "Minimize")}
                    aria-label={tr("Minimize create form", "Minimize create form")}
                    className="p-1 cat:text-gray-600 cat:hover:bg-gray-300"
                  >
                    <span aria-hidden="true">&minus;</span>
                  </button>
                </div>
                <div className="flex-1 min-h-0 overflow-hidden grid grid-cols-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1 gap-3 p-3">
                  <div className="flex flex-col gap-2 min-w-0 min-h-0 overflow-hidden">
                    <div className="shrink-0 text-sm font-semibold uppercase tracking-wide cat:text-gray-500">
                      {tr("table_create.record_fields", "[diag] table_create.record_fields")}
                    </div>
                    <div
                      className="flex-1 min-h-0 overflow-y-auto pr-2 flex flex-col gap-3"
                      data-md-create-fields=""
                    >
                      {createFields.map((f) => {
                        if (mdHas(f.flags, MdCol.COMPUTED)) return null;
                        if (hasSub(f)) {
                          return (
                            <div key={f.name} className="flex flex-col gap-2">
                              {f.sub?.filter((sub) => !mdHas(sub.flags, MdCol.COMPUTED)).map((sub) => (
                                <CreateFormField
                                  key={sub.name}
                                  field={sub}
                                  formId={`md-create-dialog-${config.table}`}
                                  options={fkOptions.get(sub.name)}
                                  tr={tr}
                                />
                              ))}
                            </div>
                          );
                        }
                        return (
                          <CreateFormField
                            key={f.name}
                            field={f}
                            formId={`md-create-dialog-${config.table}`}
                            options={fkOptions.get(f.name)}
                            tr={tr}
                          />
                        );
                      })}
                    </div>
                  </div>
                  <MdCreateHelperPane
                    config={config}
                    optionsMap={helperOptions}
                    tr={tr}
                  />
                </div>
                <div className="shrink-0 flex items-center gap-2 justify-end p-2 border-t cat:border-gray-300">
                  <button
                    type="submit"
                    className="px-3 py-1.5 text-sm cat:bg-gray-300 cat:hover:bg-gray-300/30 text-sky-900 hover:text-sky-950 dark:text-sky-200 hover:dark:text-sky-700 border-b-3 border-b-sky-200 hover:border-b-sky-700 font-medium"
                  >
                    Confirm
                  </button>
                  <button
                    type="reset"
                    className="px-3 py-1.5 text-sm cat:bg-gray-300 cat:hover:bg-gray-300/30 text-orange-900 hover:text-orange-950 dark:text-orange-200 hover:dark:text-orange-700 border-b-3 border-b-orange-200 hover:border-b-orange-700"
                  >
                    Discard
                  </button>
                </div>
              </form>
            </details>
          )}
        </div>

        <form id="md-query-form" method="GET" action={config.path} />
        <template dangerouslySetInnerHTML={{ __html: MD_QUERY_DEBOUNCE }} />

        {showDeleted && (
          <div className="mb-3 px-2 py-1 flex justify-between items-center text-sm bg-red-50 dark:bg-red-900 border border-red-200 dark:border-red-800 text-red-700 dark:text-red-300">
            <span>
              Deleted rows &mdash; restore to bring them back, or leave them here.
            </span>
            <a href={config.path} className="underline">
              Back to list
            </a>
          </div>
        )}

        {toolbar}
        <div className="bg-white dark:bg-gray-800 border-gray-200 dark:border-gray-700 overflow-scroll border">
          <table className="w-full text-left border-collapse master-table">
            <thead className="bg-slate-100 dark:bg-slate-900 dark:text-white text-slate-800">
              <tr className="border-b border-gray-200 dark:border-gray-700">
                <th className="py-1 pl-3 font-semibold">{"\u2116"}</th>
                {display.map((c) => (
                  <th key={c.name} className="py-1 pl-3 font-semibold">
                    {tr(c.label, c.label)}
                  </th>
                ))}
                {/* webc always renders the Actions header (every master row
                    carries its actions cell), so keep the columns aligned. */}
                <th className="py-1 pl-3 font-semibold">Actions</th>
              </tr>
              <QueryRow
                config={config}
                sp={sp}
                qText={qText}
                scopedCol={scopedCol}
                searchActive={searchActive}
                tr={tr}
              />
            </thead>
            <tbody id="mc-tbody" className="divide-y divide-gray-200 dark:divide-gray-700">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={display.length + 2}
                    className="pl-3 py-1.5 text-sm text-gray-500 dark:text-gray-400 text-center"
                  >
                    {tr("No", "No")} {tr(config.title, config.title)} {tr("yet.", "yet.")}
                  </td>
                </tr>
              ) : (
                rows.map((row, ri) => (
                  <MasterRow
                    key={row.id}
                    config={config}
                    row={row}
                    index={info.offset + ri + 1}
                    showDeleted={showDeleted}
                    tr={tr}
                    fkOptions={fkOptions}
                  />
                ))
              )}
            </tbody>
          </table>
        </div>

        <Pagination info={info} base={config.path} container="mc-tbody" rawSearch={rawSearch} />
      </div>
    </AdminChrome>
  );
}

// One entry point for the six /pos pages: picks the response shape from
// the query (?fragment=1 + ?child= + ?master= -> one tab-content, else the
// master fragment, else the full page).
export async function MasterChildPage({
  config,
  searchParams,
  toolbar,
}: {
  config: MdConfig;
  searchParams: Promise<Query>;
  toolbar?: ReactNode;
}) {
  const sp = await searchParams;

  if (pageFragmentRequested(sp)) {
    const childKey = firstOf(sp, "child");
    if (childKey !== null) {
      // Lazy child fetch: a present ?child= must name a real child of
      // this page and carry a valid master id. proxy.ts answers the real
      // pre-shell 404 for GETs (a React page can't return a Response);
      // notFound() is the in-render backstop.
      const masterId = firstOf(sp, "master");
      const child = config.children.find((c) => c.table === childKey);
      if (!child || masterId === null || !idValid(masterId)) notFound();
      return (
        <ChildTabFragment config={config} child={child} masterId={masterId} sp={sp} />
      );
    }
    return <MasterFragment config={config} sp={sp} />;
  }

  return <MasterFullPage config={config} sp={sp} toolbar={toolbar} />;
}
