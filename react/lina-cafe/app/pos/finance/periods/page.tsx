import Link from "next/link";
import { AdminChrome } from "@/app/ui/admin-chrome";
import { StatementBar } from "@/app/ui/statement-bar";
import { queryAll } from "@/app/lib/db";
import { getSessionUser } from "@/app/lib/auth";

export const instant = false;
export const metadata = { title: "Finance Periods" };

type PeriodRow = {
  id: string;
  period_code: string;
  start_date: string;
  end_date: string;
  status: string;
  locked_by: string | null;
  locked_at: string | null;
  lock_name: string | null;
  draft_count: number;
};

export default async function FinancePeriodsPage() {
  const user = await getSessionUser();
  const rows = queryAll<PeriodRow>(
    "SELECT p.id, p.period_code, p.start_date, p.end_date, p.status, " +
      "p.locked_by, p.locked_at, COALESCE(u.name, '') AS lock_name, " +
      "(SELECT COUNT(*) FROM journals j WHERE j.fiscal_period_id = p.id " +
      " AND j.status = 'DRAFT' AND j.deleted_at IS NULL) AS draft_count " +
      "FROM fiscal_periods p LEFT JOIN users u ON u.id = p.locked_by " +
      "WHERE p.deleted_at IS NULL ORDER BY p.period_code;",
  );
  return (
    <AdminChrome title="Finance Periods">
      <section className="px-4 py-3 max-w-3xl">
        <StatementBar active="periods" />
        <p className="text-sm mb-2">
          <Link className="text-blue hover:underline font-medium" href="/pos/finance">
            Finance
          </Link>
          <span className="text-overlay0 mx-1">·</span>
          <Link className="text-blue hover:underline font-medium" href="/pos/finance/lines">
            Journal Lines
          </Link>
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-surface0 text-text">
              <tr className="border-b border-surface1">
                <th className="px-3 py-1.5 font-medium text-xs uppercase tracking-wide">Period</th>
                <th className="px-3 py-1.5 font-medium text-xs uppercase tracking-wide">From</th>
                <th className="px-3 py-1.5 font-medium text-xs uppercase tracking-wide">To</th>
                <th className="px-3 py-1.5 font-medium text-xs uppercase tracking-wide">Status</th>
                <th className="px-3 py-1.5 font-medium text-xs uppercase tracking-wide">Drafts</th>
                <th className="px-3 py-1.5 font-medium text-xs uppercase tracking-wide">Locked by</th>
                <th className="px-3 py-1.5 w-24"></th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-2 text-center text-subtext0">
                    No fiscal periods.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const open = r.status === "OPEN";
                  return (
                    <tr key={r.id} className="border-b border-surface0">
                      <td className="px-3 py-1.5">{r.period_code}</td>
                      <td className="px-3 py-1.5">{r.start_date}</td>
                      <td className="px-3 py-1.5">{r.end_date}</td>
                      <td className="px-3 py-1.5">
                        {open ? "Open" : r.status === "LOCKED" ? "Locked" : "Closed"}
                      </td>
                      <td className="px-3 py-1.5">{Number(r.draft_count ?? 0)}</td>
                      <td className="px-3 py-1.5">
                        {r.lock_name || r.locked_by || ""}
                        {r.locked_at ? ` · ${r.locked_at.slice(0, 16).replace("T", " ")}` : ""}
                      </td>
                      <td className="px-3 py-1.5">
                        {open && (
                          <form method="POST" action={`/pos/finance/periods/${r.id}/lock`} className="inline">
                            <button
                              type="submit"
                              disabled={!user}
                              className="px-2 py-1.5 font-medium rounded bg-blue text-onbase"
                            >
                              Lock
                            </button>
                          </form>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </AdminChrome>
  );
}
