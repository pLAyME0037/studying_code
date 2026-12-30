import Link from "next/link";

// display/component/statement_bar.h.tt — persistent finance statement links
// shown on /pos/finance, /pos/finance/periods and every report view.
const ITEMS = [
  { id: "trial_balance", href: "/reports/trial_balance.html", label: "Trial Balance" },
  { id: "income_statement", href: "/reports/income_statement.html", label: "Income Statement" },
  { id: "balance_sheet", href: "/reports/balance_sheet.html", label: "Balance Sheet" },
  { id: "ar_aging", href: "/reports/ar_aging.html", label: "AR Aging" },
  { id: "ap_aging", href: "/reports/ap_aging.html", label: "AP Aging" },
  { id: "budget_vs_actual", href: "/reports/budget_vs_actual.html", label: "Budget vs Actual" },
  { id: "payroll_run", href: "/reports/payroll_run.html", label: "Payroll Run" },
  { id: "periods", href: "/pos/finance/periods", label: "Fiscal Periods" },
  { id: "all_reports", href: "/reports", label: "All Reports" },
];

export function StatementBar({ active }: { active?: string }) {
  return (
    <div className="mb-3">
      <nav className="hidden md:flex flex-wrap items-center gap-1 text-sm">
        {ITEMS.map((it) => {
          const on = active === it.id;
          return (
            <Link
              key={it.id}
              href={it.href}
              className={
                on
                  ? "px-2 py-1.5 font-medium rounded bg-blue text-onbase"
                  : "px-2 py-1.5 font-medium rounded text-subtext0 hover:text-text hover:bg-surface0"
              }
            >
              {it.label}
            </Link>
          );
        })}
      </nav>
      <details className="md:hidden relative text-sm">
        <summary className="inline-flex items-center gap-1 px-2 py-1.5 font-medium rounded text-subtext0 hover:text-text hover:bg-surface0 cursor-pointer select-none list-none">
          <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M5 12h.01M12 12h.01M19 12h.01" />
          </svg>
          Statement Bar
        </summary>
        <div className="absolute left-0 z-40 mt-1 flex flex-col gap-1 border border-surface0 bg-mantle shadow-sm rounded p-2">
          {ITEMS.map((it) => (
            <Link
              key={it.id}
              href={it.href}
              className={
                active === it.id
                  ? "px-2 py-1.5 font-medium rounded bg-blue text-onbase"
                  : "px-2 py-1.5 font-medium rounded text-subtext0 hover:text-text hover:bg-surface0"
              }
            >
              {it.label}
            </Link>
          ))}
        </div>
      </details>
    </div>
  );
}
