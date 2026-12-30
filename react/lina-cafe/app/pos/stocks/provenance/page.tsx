import Link from "next/link";
import { AdminChrome } from "@/app/ui/admin-chrome";
import { queryAll } from "@/app/lib/db";

export const instant = false;
export const metadata = { title: "Import / export audit" };

type ExportRow = {
  at: string;
  kind: string;
  file_name: string;
  bytes: number;
  row_count: number;
  file_sha256: string;
  user_name: string;
};

type BatchRow = {
  id: string;
  file_name: string;
  status: string;
  clean_rows: number;
  reject_rows: number;
  maker_name: string;
  checker_name: string;
  made_at: string;
};

// GET /pos/stocks/provenance — webc_pos serve_pos_stocks_provenance:
// append-only export_logs + import_batches maker -> checker chain.
export default async function StockProvenancePage() {
  const exports = queryAll<ExportRow>(
    "SELECT e.at, e.kind, COALESCE(e.file_name, '') AS file_name, e.bytes, " +
      "COALESCE(e.row_count, -1) AS row_count, e.file_sha256, " +
      "COALESCE(u.name, '') AS user_name " +
      "FROM export_logs e LEFT JOIN users u ON u.id = e.user_id " +
      "ORDER BY e.at DESC LIMIT 50;",
  );
  const batches = queryAll<BatchRow>(
    "SELECT b.id, COALESCE(b.file_name, '') AS file_name, b.status, " +
      "b.clean_rows, b.reject_rows, COALESCE(u.name, '') AS maker_name, " +
      "COALESCE(c.name, '') AS checker_name, b.made_at " +
      "FROM import_batches b LEFT JOIN users u ON u.id = b.maker_id " +
      "LEFT JOIN users c ON c.id = b.checker_id " +
      "ORDER BY b.made_at DESC LIMIT 50;",
  );
  return (
    <AdminChrome title="Import / export audit">
      <section className="px-4 py-3 max-w-6xl">
        <p className="text-sm mb-3">
          <Link className="text-blue hover:underline font-medium" href="/pos/stocks">
            Back to stocks
          </Link>
        </p>
        <h2 className="text-lg font-semibold mb-2">Exports (append-only)</h2>
        <div className="overflow-x-auto mb-6">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-surface0 text-text">
              <tr className="border-b border-surface1">
                <th className="px-2 py-1.5 font-medium text-xs uppercase">When</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">Kind</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">File</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">Rows</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">Bytes</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">SHA-256</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">By</th>
              </tr>
            </thead>
            <tbody>
              {exports.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-2 py-2 text-subtext0">
                    No exports logged yet.
                  </td>
                </tr>
              ) : (
                exports.map((e, i) => (
                  <tr key={`${e.at}-${i}`} data-export-log className="border-b border-surface0">
                    <td className="px-2 py-1.5 whitespace-nowrap">{e.at}</td>
                    <td className="px-2 py-1.5">{e.kind}</td>
                    <td className="px-2 py-1.5">{e.file_name}</td>
                    <td className="px-2 py-1.5">{Number(e.row_count)}</td>
                    <td className="px-2 py-1.5">{Number(e.bytes)}</td>
                    <td className="px-2 py-1.5 font-mono">{e.file_sha256.slice(0, 16)}…</td>
                    <td className="px-2 py-1.5">{e.user_name}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <h2 className="text-lg font-semibold mb-2">Import batches (maker → checker)</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-surface0 text-text">
              <tr className="border-b border-surface1">
                <th className="px-2 py-1.5 font-medium text-xs uppercase">Staged</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">Batch</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">File</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">Status</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">Clean / rejected</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">Maker</th>
                <th className="px-2 py-1.5 font-medium text-xs uppercase">Checker</th>
              </tr>
            </thead>
            <tbody>
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-2 py-2 text-subtext0">
                    No import batches yet.
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id} data-import-batch className="border-b border-surface0">
                    <td className="px-2 py-1.5 whitespace-nowrap">{b.made_at}</td>
                    <td className="px-2 py-1.5 font-mono">
                      <Link
                        className="text-blue hover:underline"
                        href={`/pos/stocks/import?batch=${encodeURIComponent(b.id)}`}
                      >
                        {b.id.slice(0, 8)}…
                      </Link>
                    </td>
                    <td className="px-2 py-1.5">{b.file_name}</td>
                    <td className="px-2 py-1.5">{b.status}</td>
                    <td className="px-2 py-1.5">
                      {Number(b.clean_rows)} / {Number(b.reject_rows)}
                    </td>
                    <td className="px-2 py-1.5">{b.maker_name}</td>
                    <td className="px-2 py-1.5">{b.checker_name || "—"}</td>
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
