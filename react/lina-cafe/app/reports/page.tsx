import Link from "next/link";
import { AdminChrome } from "@/app/ui/admin-chrome";
import { StatementBar } from "@/app/ui/statement-bar";
import { REPORTS } from "@/app/lib/reports";

export const instant = false;
export const metadata = { title: "Reports" };

export default function ReportsIndexPage() {
  return (
    <AdminChrome title="Reports">
      <section className="px-4 py-3 max-w-5xl">
        <StatementBar active="all_reports" />
        <p className="text-xs text-subtext0 mb-2">
          Internal reports · A4 preview · PDF/DOCX via LibreOffice · dated and
          bucketed reports accept from/to and period parameters.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border border-surface0">
            <thead>
              <tr className="bg-surface0 text-xs uppercase tracking-wide text-subtext0">
                <th className="px-2 py-1.5 text-left">Report</th>
                <th className="px-2 py-1.5 text-left">ID</th>
                <th className="px-2 py-1.5 text-left">Format</th>
              </tr>
            </thead>
            <tbody>
              {REPORTS.map((rep) => (
                <tr key={rep.id} className="border-t border-surface0 hover:bg-surface1/40">
                  <td className="px-2 py-1.5">{rep.title}</td>
                  <td className="px-2 py-1.5 font-mono text-xs">{rep.id}</td>
                  <td className="px-2 py-1.5">
                    <Link className="text-blue hover:underline font-medium" href={`/reports/${rep.id}.html`}>
                      View
                    </Link>
                    <span className="text-overlay0 mx-1">·</span>
                    <a className="text-blue hover:underline font-medium" href={`/reports/${rep.id}.csv`}>
                      CSV
                    </a>
                    <span className="text-overlay0 mx-1">·</span>
                    <a className="text-blue hover:underline font-medium" href={`/reports/${rep.id}.json`}>
                      JSON
                    </a>
                    <span className="text-overlay0 mx-1">·</span>
                    <a className="text-blue hover:underline font-medium" href={`/reports/${rep.id}.pdf`}>
                      PDF
                    </a>
                    <span className="text-overlay0 mx-1">·</span>
                    <a className="text-blue hover:underline font-medium" href={`/reports/${rep.id}.docx`}>
                      DOCX
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </AdminChrome>
  );
}
