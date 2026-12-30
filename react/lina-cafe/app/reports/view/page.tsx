import Link from "next/link";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { AdminChrome } from "@/app/ui/admin-chrome";
import { StatementBar } from "@/app/ui/statement-bar";
import {
  REPORTS,
  findReport,
  parseReportParams,
  reportHasRange,
  reportViewUrl,
} from "@/app/lib/reports";

export const instant = false;
export const metadata = { title: "Reports" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(v: string | string[] | undefined): string | undefined {
  return Array.isArray(v) ? v[0] : v;
}

export default async function ReportViewPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await connection();
  const sp = await searchParams;
  const id = one(sp.id) ?? "";
  const def = findReport(id);
  if (!def) notFound();

  const q = new URLSearchParams();
  for (const key of ["from", "to", "period"]) {
    const v = one(sp[key]);
    if (v) q.set(key, v);
  }
  const params = parseReportParams(q, def);
  if (!params) {
    return (
      <AdminChrome title="Reports">
        <section className="px-4 py-3 max-w-5xl">
          <StatementBar active={def.id} />
          <p className="text-sm text-red">Invalid date range or period bucket.</p>
          <Link className="text-blue hover:underline text-sm" href="/reports">
            All reports
          </Link>
        </section>
      </AdminChrome>
    );
  }

  const suffix: string[] = [];
  if (params.bucket) suffix.push(`period=${encodeURIComponent(params.bucket.value)}`);
  if (reportHasRange(def)) {
    suffix.push(`from=${encodeURIComponent(params.from)}`);
    suffix.push(`to=${encodeURIComponent(params.to)}`);
  }
  const qs = suffix.join("&");
  const href = (ext: string) => `/reports/${def.id}.${ext}${qs ? `?${qs}` : ""}`;
  const rawUrl = reportViewUrl(def, params, true);

  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const first = today.slice(0, 8) + "01";
  const yStart = today.slice(0, 4) + "-01-01";
  const lastMonthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0))
    .toISOString()
    .slice(0, 10);
  const lastMonthStart = lastMonthEnd.slice(0, 8) + "01";
  const periodPre = params.bucket ? `period=${encodeURIComponent(params.bucket.value)}&` : "";
  const preset = (f: string, t: string) => {
    const x = new URLSearchParams();
    x.set("id", def.id);
    if (params.bucket) x.set("period", params.bucket.value);
    x.set("from", f);
    x.set("to", t);
    return `/reports/view?${x.toString()}`;
  };
  const dated = reportHasRange(def);
  const bucketed = (def.buckets?.length ?? 0) > 0;

  return (
    <AdminChrome title={def.title}>
      <section className="px-4 py-3 max-w-5xl">
        <StatementBar active={def.id} />
        {dated || bucketed ? (
          <form
            method="get"
            action="/reports/view"
            className="flex flex-wrap items-end gap-2 mb-2"
          >
            <input type="hidden" name="id" value={def.id} />
            {dated ? (
              <>
                <label className="text-xs text-subtext0">
                  From
                  <input
                    type="date"
                    name="from"
                    defaultValue={params.from}
                    className="block mt-1 border border-surface0 bg-base text-text p-1.5 text-sm"
                  />
                </label>
                <label className="text-xs text-subtext0">
                  To
                  <input
                    type="date"
                    name="to"
                    defaultValue={params.to}
                    className="block mt-1 border border-surface0 bg-base text-text p-1.5 text-sm"
                  />
                </label>
              </>
            ) : null}
            {bucketed ? (
              <label className="text-xs text-subtext0">
                Period
                <select
                  name="period"
                  defaultValue={params.bucket?.value ?? "day"}
                  className="block mt-1 border border-surface0 bg-base text-text p-1.5 text-sm"
                >
                  {(def.buckets ?? []).map((b) => (
                    <option key={b.value} value={b.value}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <button
              type="submit"
              className="px-3 py-1.5 rounded bg-blue text-onbase text-sm font-medium"
            >
              Apply
            </button>
          </form>
        ) : (
          <p className="text-xs text-subtext0 mb-2">
            Snapshot report — no date options.
          </p>
        )}
        {dated ? (
          <div className="flex flex-wrap gap-2 mb-2 text-sm">
            <Link className="text-blue hover:underline font-medium" href={preset(today, today)}>Today</Link>
            <Link className="text-blue hover:underline font-medium" href={preset(first, today)}>This Month</Link>
            <Link className="text-blue hover:underline font-medium" href={preset(lastMonthStart, lastMonthEnd)}>Last Month</Link>
            <Link className="text-blue hover:underline font-medium" href={preset(yStart, today)}>This Year</Link>
          </div>
        ) : null}
        <p className="text-sm mb-2">
          <a className="text-blue hover:underline font-medium" href={href("pdf")}>PDF</a>
          <span className="text-overlay0 mx-1">·</span>
          <a className="text-blue hover:underline font-medium" href={href("docx")}>DOCX</a>
          <span className="text-overlay0 mx-1">·</span>
          <a className="text-blue hover:underline font-medium" href={href("csv")}>CSV</a>
          <span className="text-overlay0 mx-1">·</span>
          <a className="text-blue hover:underline font-medium" href={href("json")}>JSON</a>
          <span className="text-overlay0 mx-2">{periodPre ? "" : ""}</span>
          <Link className="text-blue hover:underline font-medium" href="/reports">All reports</Link>
        </p>
        <div className="flex justify-center bg-surface0 rounded p-3">
          <iframe
            className="h-[120vh] max-w-full aspect-[1240/1754] border border-surface1 bg-white"
            allowFullScreen
            title={def.title}
            src={rawUrl}
          />
        </div>
        <p className="text-xs text-subtext0 mt-2">
          {REPORTS.length} reports available.
        </p>
      </section>
    </AdminChrome>
  );
}
