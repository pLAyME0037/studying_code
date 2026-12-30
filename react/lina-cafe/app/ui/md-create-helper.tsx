import type { MdConfig, MdField, MdOption } from "@/app/lib/master-child";
import { MdCol, mdHas, mdKind } from "@/app/lib/md-flags";

// display/component/md_create_helper.h.tt — the right-hand helper pane in
// the master create overlay. Every non-computed create field (including
// composite sub-columns) gets one hidden helper item keyed by
// data-md-helper-for; MdFuzzy.js activates it when its left field gains
// focus/click and keeps its value/recommendations in sync.
//
// Lina delta: MdFuzzy.js's date/time picker code is shared with webc; the
// date branch uses data-md-helper-date and the time branch uses
// data-md-helper-time (webc's template emits data-md-helper-date on both,
// which MdFuzzy.js's syncTimeHelper never finds — fixed here).

export type MdHelperFields = {
  field: MdField;
  alwaysNone: boolean;
};

type Tr = (key: string, fallback: string) => string;

export function mdHelperKind(field: MdField): string {
  const kind = mdKind(field.flags);
  if (kind === MdCol.IMG) return "img";
  if (kind === MdCol.FK_SELECT || (kind === MdCol.INPUT_SELECT && field.fk !== undefined)) {
    return kind === MdCol.INPUT_SELECT ? "input-select" : "fk-list";
  }
  if (field.choices !== undefined) return "choices";
  if (kind === MdCol.TEXTAREA) return "textarea";
  if (kind === MdCol.DATE) return "date";
  if (kind === MdCol.TIME) return "time";
  if (kind === MdCol.INPUT_SELECT) return "input-select";
  return "input";
}

function fkWidget(field: MdField): boolean {
  const kind = mdKind(field.flags);
  return kind === MdCol.FK_SELECT || (kind === MdCol.INPUT_SELECT && field.fk !== undefined);
}

function choiceValue(c: string | { value: string; label: string }): string {
  return typeof c === "string" ? c : c.value;
}

function choiceLabel(c: string | { value: string; label: string }): string {
  return typeof c === "string" ? c : c.label;
}

export function mdCreateHelperFields(fields: MdField[]): MdHelperFields[] {
  const out: MdHelperFields[] = [];
  for (const f of fields) {
    if (mdHas(f.flags, MdCol.COMPUTED)) continue;
    if (f.sub !== undefined && f.sub.length > 0) {
      for (const s of f.sub) {
        if (mdHas(s.flags, MdCol.COMPUTED)) continue;
        out.push({ field: s, alwaysNone: false });
      }
    } else {
      out.push({ field: f, alwaysNone: true });
    }
  }
  return out;
}

export function MdCreateHelperItem({
  field,
  alwaysNone,
  options,
  table,
  tr,
}: {
  field: MdField;
  alwaysNone: boolean;
  options: MdOption[];
  table: string;
  tr: Tr;
}) {
  const kind = mdHelperKind(field);
  const required = mdHas(field.flags, MdCol.REQUIRED);
  const label = tr(field.label, field.label);
  const name = field.name;
  const cacheKey = `${table}:${name}`;

  return (
    <div
      className="flex-1 min-h-0 flex flex-col gap-2 min-w-0 overflow-hidden hidden"
      data-md-helper-item=""
      data-md-helper-for={name}
      data-md-helper-kind={kind}
      data-md-helper-type={String(mdKind(field.flags))}
      data-md-cache-key={cacheKey}
    >
      <div className="shrink-0 flex items-center justify-between gap-2">
        <div className="text-sm font-semibold text-gray-700 dark:text-gray-200">
          {label}
        </div>
        <span
          className="text-[10px] uppercase tracking-wide px-1 py-0.5 border border-gray-300 dark:border-gray-600 bg-gray-200 dark:bg-gray-700 text-gray-600 dark:text-gray-300"
          data-md-helper-required=""
        >
          {required ? tr("Required", "Required") : tr("Optional", "Optional")}
        </span>
      </div>

      {kind === "textarea" && (
        <label className="flex-1 min-h-0 flex flex-col gap-1 text-sm text-gray-500 dark:text-gray-400">
          <span>{tr("Text content", "Text content")}</span>
          <textarea
            rows={8}
            data-md-helper-textarea=""
            className="flex-1 min-h-40 w-full px-2 py-2 text-base border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-700 dark:text-gray-200 resize-none"
          />
        </label>
      )}

      {kind === "img" && (
        <div className="md-helper-preview flex-1 min-h-32 w-full flex items-center justify-center overflow-hidden border border-gray-300 dark:border-gray-600 bg-gray-200 dark:bg-gray-800">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img data-md-helper-img="" alt="" className="md-helper-img max-h-full max-w-full object-contain hidden" />
          <span data-md-helper-img-empty="" className="text-sm text-gray-500 dark:text-gray-400">
            {tr("No image selected", "No image selected")}
          </span>
        </div>
      )}

      {kind === "choices" && (
        <ul
          className="flex-1 min-h-0 overflow-y-auto border border-gray-300 dark:border-gray-600 divide-y divide-gray-300 dark:divide-gray-600"
          role="listbox"
          tabIndex={0}
          data-md-rec-list=""
          data-md-rec-kind="choices"
          aria-label={label}
        >
          {(field.choices ?? []).map((c) => {
            const val = choiceValue(c);
            const text = choiceLabel(c);
            return (
              <li key={val} role="none">
                <button
                  type="button"
                  role="option"
                  aria-selected="false"
                  tabIndex={-1}
                  className="md-rec-item block w-full text-left px-2.5 py-2 text-sm leading-snug text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-700"
                  data-md-rec-value={text}
                  data-md-rec-id={val}
                >
                  {text}
                </button>
              </li>
            );
          })}
          <li role="none" className="hidden px-2.5 py-2 text-sm text-gray-500 dark:text-gray-400" data-md-rec-empty="">
            {tr("No matches", "No matches")}
          </li>
        </ul>
      )}

      {(kind === "fk-list" || kind === "input-select") && (
        <div className="flex-1 min-h-0 flex flex-col gap-1.5 min-w-0 overflow-hidden">
          <input
            type="search"
            data-md-helper-filter=""
            placeholder={`${tr("Filter...", "Filter...")}`}
            autoComplete="off"
            aria-label={`${tr("Filter", "Filter")} ${label}`}
            className="shrink-0 w-full px-2 py-2 text-sm border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-700 dark:text-gray-200"
          />
          <div
            className="flex-1 min-h-0 overflow-y-auto border border-gray-300 dark:border-gray-600 divide-y divide-gray-300 dark:divide-gray-600"
            role="listbox"
            tabIndex={0}
            data-md-rec-list=""
            aria-label={label}
            data-md-rec-kind={kind}
          >
            {fkWidget(field) && (alwaysNone || !required) && (
              <button
                type="button"
                role="option"
                aria-selected="false"
                tabIndex={-1}
                className="md-rec-item block w-full text-left px-2.5 py-2 text-sm leading-snug text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-700"
                data-md-rec-value="None"
                data-md-rec-id=""
              >
                None
              </button>
            )}
            {options.map((o) => (
              <button
                key={`${o.id}\u0000${o.label}`}
                type="button"
                role="option"
                aria-selected="false"
                tabIndex={-1}
                className="md-rec-item block w-full text-left px-2.5 py-2 text-sm leading-snug text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-700"
                data-md-rec-value={o.label}
                data-md-rec-id={o.id}
              >
                {o.label}
              </button>
            ))}
            <div className="hidden px-2.5 py-2 text-sm text-gray-500 dark:text-gray-400" data-md-rec-empty="">
              {tr("No matches", "No matches")}
            </div>
          </div>
        </div>
      )}

      {kind === "date" && (
        <div className="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-2 min-w-0" data-md-helper-date="">
          <label className="flex flex-col gap-0.5 text-[11px] text-gray-500 dark:text-gray-400">
            <span>{tr("Date", "Date")} (YYYY-MM-DD)</span>
            <input
              type="text"
              data-md-date-text=""
              placeholder="YYYY-MM-DD"
              inputMode="numeric"
              maxLength={10}
              autoComplete="off"
              className="w-full min-w-0 px-0.5 py-1.5 text-sm border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-700 dark:text-gray-200"
            />
          </label>
          <div className="flex flex-col gap-1 min-w-0">
            <div className="text-[11px] text-gray-500 dark:text-gray-400">{tr("Year", "Year")}</div>
            <div className="flex items-center gap-1 min-w-0">
              <button
                type="button"
                data-md-date-year-dec=""
                aria-label="Previous year"
                className="px-2 py-1 text-xs border border-gray-300 dark:border-gray-600 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600"
              >
                &minus;
              </button>
              <input
                type="number"
                data-md-date-year=""
                min="1900"
                max="2200"
                placeholder="YYYY"
                inputMode="numeric"
                autoComplete="off"
                className="w-full min-w-0 px-1 py-1 text-xs text-center border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-700 dark:text-gray-200"
              />
              <button
                type="button"
                data-md-date-year-inc=""
                aria-label="Next year"
                className="px-2 py-1 text-xs border border-gray-300 dark:border-gray-600 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600"
              >
                +
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <div className="text-[11px] text-gray-500 dark:text-gray-400">{tr("Month", "Month")}</div>
            <div className="grid grid-cols-6 gap-1" role="listbox" data-md-date-month-list="" aria-label={tr("Month", "Month")}>
              {Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0")).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="option"
                  aria-selected="false"
                  data-md-date-month={m}
                  className="px-1 py-1 text-xs border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-700"
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <div className="text-[11px] text-gray-500 dark:text-gray-400">{tr("Day", "Day")}</div>
            <div className="grid grid-cols-7 gap-1" role="listbox" data-md-date-day-list="" aria-label={tr("Day", "Day")}>
              {Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0")).map((d) => (
                <button
                  key={d}
                  type="button"
                  role="option"
                  aria-selected="false"
                  data-md-date-day={d}
                  className="px-1 py-1 text-xs border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-700"
                >
                  {d}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            data-md-date-today=""
            className="p-1 self-start text-xs border border-gray-300 dark:border-gray-600 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600"
          >
            {tr("Current Date", "Current Date")}
          </button>
        </div>
      )}

      {kind === "time" && (
        <div className="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-2 min-w-0" data-md-helper-time="">
          <label className="flex flex-col gap-0.5 text-[11px] text-gray-500 dark:text-gray-400">
            <span>{tr("Time", "Time")} (HH:MM)</span>
            <input
              type="text"
              data-md-time-text=""
              placeholder="HH:MM or HH:MM AM/PM"
              maxLength={11}
              autoComplete="off"
              className="w-full min-w-0 px-0.5 py-1.5 text-sm border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-700 dark:text-gray-200"
            />
          </label>
          <div className="flex flex-col gap-1 min-w-0">
            <div className="text-[11px] text-gray-500 dark:text-gray-400">{tr("Hour", "Hour")}</div>
            <div className="grid grid-cols-6 gap-1" role="listbox" data-md-time-hour-list="" aria-label={tr("Hour", "Hour")}>
              {Array.from({ length: 12 }, (_, i) => i + 1).map((h) => (
                <button
                  key={h}
                  type="button"
                  role="option"
                  aria-selected="false"
                  data-md-time-hour={String(h)}
                  className="px-1 py-1 text-xs border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-700"
                >
                  {h}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <div className="text-[11px] text-gray-500 dark:text-gray-400">{tr("Minute", "Minute")}</div>
            <div className="grid grid-cols-10 gap-1 max-h-32 overflow-y-auto" role="listbox" data-md-time-minute-list="" aria-label={tr("Minute", "Minute")}>
              {Array.from({ length: 60 }, (_, i) => String(i).padStart(2, "0")).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="option"
                  aria-selected="false"
                  data-md-time-minute={m}
                  className="px-0.5 py-0.5 text-[11px] border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-700"
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-1 min-w-0">
            <div className="text-[11px] text-gray-500 dark:text-gray-400">{tr("Period", "Period")}</div>
            <div className="grid grid-cols-2 gap-1" role="listbox" data-md-time-period-list="" aria-label={tr("Period", "Period")}>
              {["AM", "PM"].map((p) => (
                <button
                  key={p}
                  type="button"
                  role="option"
                  aria-selected="false"
                  data-md-time-period={p}
                  className="px-2 py-1 text-xs font-medium border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-700"
                >
                  {p}
                </button>
              ))}
            </div>
          </div>
          <button
            type="button"
            data-md-time-now=""
            className="p-1 self-start text-xs border border-gray-300 dark:border-gray-600 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-200 hover:bg-gray-300 dark:hover:bg-gray-600"
          >
            {tr("Current Time", "Current Time")}
          </button>
        </div>
      )}

      {kind === "input" && (
        <div className="text-sm text-gray-500 dark:text-gray-400" data-md-helper-hint="">
          {tr("Type the value directly in the field.", "Type the value directly in the field.")}
        </div>
      )}
    </div>
  );
}

export function MdCreateHelperPane({
  config,
  optionsMap,
  tr,
}: {
  config: MdConfig;
  optionsMap: Map<string, MdOption[]>;
  tr: Tr;
}) {
  const items = mdCreateHelperFields(config.fields);
  return (
    <div
      className="min-w-0 min-h-0 overflow-hidden border-t md:border-t-0 md:border-l border-gray-300 dark:border-gray-700 pt-2 md:pt-0 md:pl-3 flex flex-col gap-2"
      data-md-create-helper=""
    >
      <div className="shrink-0 text-sm font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">
        {tr("Auto Complete", "Auto Complete")}
      </div>
      <div
        className="shrink-0 text-sm text-gray-500 dark:text-gray-400 border border-gray-300 dark:border-gray-600 bg-gray-200 dark:bg-gray-700 p-2"
        data-md-helper-empty=""
      >
        {tr("Select a field to see suggestions and helpers.", "Select a field to see suggestions and helpers.")}
      </div>
      {items.map(({ field, alwaysNone }) => (
        <MdCreateHelperItem
          key={field.name}
          field={field}
          alwaysNone={alwaysNone}
          options={optionsMap.get(field.name) ?? []}
          table={config.table}
          tr={tr}
        />
      ))}
    </div>
  );
}
