import Link from "next/link";
import { AdminChrome } from "@/app/ui/admin-chrome";
import { StatementBar } from "@/app/ui/statement-bar";
import { queryAll } from "@/app/lib/db";

export const instant = false;
export const metadata = { title: "Journal Lines" };

type LineRow = {
  id: string;
  journal_id: string;
  reference_type: string;
  reference_id: string | null;
  description: string;
  post_date: string;
  status: string;
  account_code: string;
  account_name: string;
  is_debit: number;
  base_amount_khr: number;
  memo: string | null;
};

export default async function FinanceLinesPage() {
  const rows = queryAll<LineRow>(
    "SELECT l.id, l.journal_id, j.reference_type, j.reference_id, " +
      "j.description, j.post_date, j.status, a.account_code, a.account_name, " +
      "l.is_debit, l.base_amount_khr, l.memo " +
      "FROM journal_lines l JOIN journals j ON j.id = l.journal_id " +
      "JOIN chart_of_accounts a ON a.id = l.account_id " +
      "WHERE j.deleted_at IS NULL ORDER BY j.post_date DESC, l.sort_order ASC " +
      "LIMIT 500;",
  );
  return (
    <AdminChrome title="Journal Lines">
      <section className="px-4 py-3 max-w-6xl">
        <StatementBar active="lines" />
        <div className="mb-2 flex gap-2 text-sm">
          <Link className="px-2 py-1.5 font-medium rounded text-subtext0 hover:text-text hover:bg-surface0" href="/pos/finance">Finance</Link>
          <Link className="px-2 py-1.5 font-medium rounded bg-blue text-onbase" href="/pos/finance/lines">Journal Lines</Link>
          <Link className="px-2 py-1.5 font-medium rounded text-subtext0 hover:text-text hover:bg-surface0" href="/pos/finance/periods">Fiscal Periods</Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-surface0 text-text">
              <tr className="border-b border-surface1">
                <th className="px-2 py-1.5 text-xs uppercase">Date</th>
                <th className="px-2 py-1.5 text-xs uppercase">Source</th>
                <th className="px-2 py-1.5 text-xs uppercase">Description</th>
                <th className="px-2 py-1.5 text-xs uppercase">Account</th>
                <th className="px-2 py-1.5 text-xs uppercase">Dr/Cr</th>
                <th className="px-2 py-1.5 text-xs uppercase text-right">Amount KHR</th>
                <th className="px-2 py-1.5 text-xs uppercase">Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-2 py-2 text-center text-subtext0">
                    No journal lines posted yet.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b border-surface0">
                    <td className="px-2 py-1.5 whitespace-nowrap">{String(r.post_date).slice(0, 16).replace("T", " ")}</td>
                    <td className="px-2 py-1.5">{r.reference_type}{r.reference_id ? ` · ${r.reference_id.slice(0, 8)}` : ""}</td>
                    <td className="px-2 py-1.5">{r.description}</td>
                    <td className="px-2 py-1.5">{r.account_code} {r.account_name}</td>
                    <td className="px-2 py-1.5">{Number(r.is_debit) ? "Debit" : "Credit"}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums">{Number(r.base_amount_khr ?? 0).toLocaleString("en-US")}</td>
                    <td className="px-2 py-1.5">{r.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </AdminChrome>
  );
}
