"use client";

// display/pos/sale.h.tt — the state-driven till. The facet finder and the
// line list are React state here instead of DOM surgery: every facet's
// options are re-derived from the units that pass the OTHER facets, so a
// combination can never cancel itself out (sale.c's comment on the
// cascading finder). The server action does the money + stock write.
import { useActionState, useMemo, useRef, useState } from "react";
import { completeSale } from "./actions";

export type SaleUnit = {
  key: string;
  name: string;
  sku: string;
  psku: string;
  barcode: string;
  cat: string;
  type: string;
  price: number;
};

type FacetKey = "cat" | "type" | "sku" | "bar";
type Selection = Record<FacetKey, string>;
type UnitField = "cat" | "type" | "sku" | "psku" | "barcode";

type Facet = {
  key: FacetKey;
  fields: UnitField[];
  all: string;
  label: string;
};

const FACETS: Facet[] = [
  { key: "cat", fields: ["cat"], all: "All categories", label: "Category" },
  { key: "type", fields: ["type"], all: "All types", label: "Type" },
  { key: "sku", fields: ["sku", "psku"], all: "All SKUs", label: "SKU" },
  { key: "bar", fields: ["barcode"], all: "All barcodes", label: "Barcode" },
];

const EMPTY: Selection = { cat: "", type: "", sku: "", bar: "" };

function fmt(n: number): string {
  return (Math.round(n * 100) / 100).toFixed(2);
}

// A unit passes every selected facet except the one named in `skip`.
function passes(unit: SaleUnit, sel: Selection, skip: FacetKey | null): boolean {
  for (const facet of FACETS) {
    if (facet.key === skip) continue;
    const value = sel[facet.key];
    if (value === "") continue;
    if (!facet.fields.some((f) => unit[f] === value)) return false;
  }
  return true;
}

// The values a facet may offer right now: what the units matching all the
// OTHER selected facets carry.
function facetOptions(
  units: SaleUnit[],
  sel: Selection,
  facet: Facet,
): string[] {
  const seen = new Set<string>();
  for (const unit of units) {
    if (!passes(unit, sel, facet.key)) continue;
    for (const f of facet.fields) {
      const v = unit[f];
      if (v !== "") seen.add(v);
    }
  }
  return [...seen].sort();
}

type Line = {
  index: number;
  key: string;
  label: string;
  price: number;
  qty: number;
};

export function SaleForm({
  canSell,
  units,
}: {
  canSell: boolean;
  units: SaleUnit[];
}) {
  const [state, formAction] = useActionState(completeSale, { error: "" });
  const [sel, setSel] = useState<Selection>(EMPTY);
  const [picked, setPicked] = useState("");
  const [qty, setQty] = useState("1");
  const [lines, setLines] = useState<Line[]>([]);
  const seq = useRef(0);

  const options = useMemo(() => {
    const map: Record<FacetKey, string[]> = {
      cat: [],
      type: [],
      sku: [],
      bar: [],
    };
    for (const facet of FACETS) {
      map[facet.key] = facetOptions(units, sel, facet);
    }
    return map;
  }, [units, sel]);

  // A selection that no longer survives the other filters is dropped, the
  // same way the vanilla picker's <select> falls back when its option goes.
  const effective = useMemo(() => {
    const next: Selection = { cat: "", type: "", sku: "", bar: "" };
    for (const facet of FACETS) {
      if (options[facet.key].includes(sel[facet.key])) {
        next[facet.key] = sel[facet.key];
      }
    }
    return next;
  }, [options, sel]);

  const products = useMemo(
    () => units.filter((u) => passes(u, effective, null)),
    [units, effective],
  );

  const pickedUnit = products.find((u) => u.key === picked);

  const total = lines.reduce((sum, l) => sum + l.price * l.qty, 0);

  function addLine() {
    if (!pickedUnit) return;
    const parsed = Number.parseInt(qty, 10);
    const count = parsed > 0 ? parsed : 1;
    const line: Line = {
      index: seq.current,
      key: pickedUnit.key,
      label: `${pickedUnit.name} - ${pickedUnit.sku !== "" ? pickedUnit.sku : pickedUnit.psku}`,
      price: pickedUnit.price,
      qty: count,
    };
    seq.current += 1;
    setLines([...lines, line]);
    setPicked("");
    setQty("1");
  }

  return (
    <div className="bg-mantle border border-surface0" suppressHydrationWarning>
      <div className="bg-gray-500 dark:text-gray-200 text-gray-900 px-4 py-2 flex items-center justify-between">
        <div className="text-sm font-semibold">New sale</div>
        <div className="text-sm font-semibold text-subtext0 uppercase tracking-wide mb-1">
          Find product
        </div>
        <a href="/pos/orders" className="text-xs text-onbase/80 hover:underline">
          Orders
        </a>
      </div>

      {state.error !== "" && (
        <div className="bg-red/10 border-l-2 border-red text-red px-3 py-2 text-xs m-3">
          {state.error}
        </div>
      )}

      {!canSell && (
        <div className="px-4 py-6 text-sm text-subtext0">
          This account isn&apos;t linked to a staff record with a branch, so it
          can&apos;t record a sale. Ask a manager to link it under{" "}
          <a href="/pos/staff" className="text-blue hover:underline">
            Staff
          </a>
          .
        </div>
      )}

      {canSell && (
        <form action={formAction} className="p-4 space-y-4">
          <div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
              {FACETS.map((facet) => (
                <label key={facet.key} className="text-xs text-subtext0">
                  {facet.label}
                  <select
                    id={`sale-${facet.key}`}
                    value={effective[facet.key]}
                    onChange={(e) =>
                      setSel({ ...sel, [facet.key]: e.target.value })
                    }
                    className="mt-1 w-full bg-base border border-surface0 text-sm px-2 py-1.5"
                  >
                    <option value="">{facet.all}</option>
                    {options[facet.key].map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap items-end gap-3 mt-3">
              <label className="flex-1 min-w-40 text-xs text-subtext0">
                Product
                <select
                  id="sale-product"
                  value={pickedUnit ? pickedUnit.key : ""}
                  onChange={(e) => setPicked(e.target.value)}
                  className="mt-1 w-full bg-base border border-surface0 text-sm px-2 py-1.5"
                >
                  <option value="">Select product...</option>
                  {products.map((u) => (
                    <option key={u.key} value={u.key}>
                      {u.name} - {u.sku !== "" ? u.sku : u.psku}
                    </option>
                  ))}
                </select>
              </label>
              <div className="text-xs text-subtext0">
                Price
                <div
                  id="sale-price"
                  className="mt-1 px-3 py-2 text-sm font-mono bg-surface0 border border-surface0 text-text"
                >
                  {pickedUnit ? fmt(pickedUnit.price) : "-"}
                </div>
              </div>
              <label className="w-24 text-xs text-subtext0">
                Qty
                <input
                  id="sale-qty"
                  type="number"
                  value={qty}
                  min={1}
                  step={1}
                  onChange={(e) => setQty(e.target.value)}
                  className="mt-1 w-full bg-base border border-surface0 text-sm px-2 py-1.5"
                />
              </label>
              <button
                type="button"
                onClick={addLine}
                className="text-sm text-blue border border-surface0 px-3 py-2"
              >
                + Add line
              </button>
            </div>
          </div>

          <div id="sale-lines" className="space-y-2">
            {lines.map((line) => (
              <div
                key={line.index}
                data-line=""
                className="flex items-center gap-2 text-sm border-t border-surface0 pt-2"
              >
                <input
                  type="hidden"
                  name={`line${line.index}_item`}
                  value={line.key}
                />
                <input
                  type="hidden"
                  name={`line${line.index}_qty`}
                  value={String(line.qty)}
                />
                <div className="flex-1 min-w-0 truncate">{line.label}</div>
                <div className="w-20 text-right text-subtext0">
                  {fmt(line.price)}
                </div>
                <div className="w-10 text-right">x{line.qty}</div>
                <div className="w-24 text-right font-mono">
                  {fmt(line.price * line.qty)}
                </div>
                <button
                  type="button"
                  data-rm=""
                  aria-label="Remove line"
                  onClick={() =>
                    setLines(lines.filter((l) => l.index !== line.index))
                  }
                  className="text-red px-1"
                >
                  ✕
                </button>
              </div>
            ))}
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-surface0">
            <div className="text-sm">
              Total&nbsp;
              <span id="sale-total" className="font-semibold">
                {fmt(total)}
              </span>
            </div>
            <button
              type="submit"
              className="bg-blue text-onbase text-sm px-4 py-2"
            >
              Complete sale (paid)
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

// Suppress hydration warnings for template-injected data-ctp attributes
// that can't be consistent between server and client renderers.
SaleForm.suppressHydrationWarning = true;
