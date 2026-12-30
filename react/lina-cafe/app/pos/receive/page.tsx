import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { AdminChrome } from "@/app/ui/admin-chrome";
import { queryAll, queryOne } from "@/app/lib/db";
import { devMode } from "@/app/lib/dev";

export const instant = false;
export const metadata = { title: "Receive Stock" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

type PoHeader = {
  id: string;
  status: string;
  po_number: string;
  vendor_name: string;
};

type PoLine = {
  id: string;
  name: string;
  ordered_qty_milli: number;
  received_qty_milli: number;
  unit_cost_khr: number;
};

type PoListRow = {
  id: string;
  po_number: string;
  vendor_name: string;
  status: string;
  lines: number;
};

function first(v: string | string[] | undefined): string {
  if (Array.isArray(v)) return v[0] ?? "";
  return v ?? "";
}

// GET /pos/receive[?po=<id>] — webc_pos serve_pos_receive (receive.c).
// Dev-only GRN receiving page: open purchase orders, or one PO's receive
// form with ordered/received/remaining lines and receipt history.
export default async function ReceivePage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await connection();
  if (!devMode()) notFound();
  const sp = await searchParams;
  const po = first(sp.po);

  if (po) {
    if (po.length >= 64) notFound();
    const header = queryOne<PoHeader>(
      "SELECT po.id, po.status, po.po_number, v.vendor_name " +
        "FROM purchase_orders po JOIN vendors v ON v.id = po.vendor_id " +
        "WHERE po.id = ?;",
      po,
    );
    if (!header) notFound();
    const open =
      header.status === "APPROVED" || header.status === "PARTIAL_RECEIVED";
    const lines = queryAll<PoLine>(
      "SELECT i.id, p.name, i.ordered_qty_milli, i.received_qty_milli, " +
        "i.unit_cost_khr FROM purchase_order_items i " +
        "JOIN products p ON p.id = i.product_id " +
        "WHERE i.po_id = ? ORDER BY p.name;",
      po,
    );
    const receipts = queryAll<{ grn_number: string; received_at: string }>(
      "SELECT grn_number, received_at FROM goods_receipts " +
        "WHERE po_id = ? ORDER BY received_at DESC, grn_number DESC;",
      po,
    );
    return (
      <AdminChrome title="Receive Stock">
        <section className="px-4 py-3 max-w-3xl">
          <p className="text-sm mb-2">
            <Link className="text-blue hover:underline font-medium" href="/pos/receive">
              Purchase orders
            </Link>
          </p>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="text-base font-semibold">{header.po_number}</span>
            <span className="text-sm text-subtext0">{header.vendor_name}</span>
            <span className="px-1.5 py-0.5 text-xs font-medium rounded bg-surface1 text-subtext0">
              {header.status}
            </span>
          </div>
          {!open && (
            <p className="text-sm text-subtext0 mb-2">
              This purchase order is not open for receiving.
            </p>
          )}
          <form method="POST" action={`/pos/receive/${po}/confirm`}>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead className="bg-surface0 text-text">
                  <tr className="border-b border-surface1">
                    <th className="px-3 py-1.5 font-medium text-xs uppercase">Product</th>
                    <th className="px-3 py-1.5 font-medium text-xs uppercase">Ordered</th>
                    <th className="px-3 py-1.5 font-medium text-xs uppercase">Received</th>
                    <th className="px-3 py-1.5 font-medium text-xs uppercase">Remaining</th>
                    <th className="px-3 py-1.5 font-medium text-xs uppercase">Unit cost (KHR)</th>
                    <th className="px-3 py-1.5 font-medium text-xs uppercase">Receive qty (milli)</th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((ln) => {
                    const ordered = Number(ln.ordered_qty_milli ?? 0);
                    const recvd = Number(ln.received_qty_milli ?? 0);
                    const remain = Math.max(0, ordered - recvd);
                    return (
                      <tr key={ln.id} className="border-b border-surface0">
                        <td className="px-3 py-1.5">{ln.name}</td>
                        <td className="px-3 py-1.5">{ordered}</td>
                        <td className="px-3 py-1.5">{recvd}</td>
                        <td className="px-3 py-1.5">{remain}</td>
                        <td className="px-3 py-1.5">{Number(ln.unit_cost_khr ?? 0)}</td>
                        <td className="px-3 py-1.5">
                          {open && remain > 0 ? (
                            <input
                              type="number"
                              name={`recv_${ln.id}`}
                              defaultValue={remain}
                              min={0}
                              step={1}
                              className="w-28 px-2 py-1 border border-surface1 bg-surface0 rounded text-sm text-text"
                            />
                          ) : (
                            <span className="text-subtext0">—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {open && (
              <>
                <p className="text-xs text-subtext0 mt-2">
                  Quantities are milli-units (1000 = 1). Blank lines are skipped; a
                  line cannot receive more than its remaining quantity.
                </p>
                <button
                  type="submit"
                  className="mt-2 px-3 py-1.5 font-medium rounded bg-blue text-onbase"
                >
                  Receive
                </button>
              </>
            )}
          </form>
          {receipts.length > 0 && (
            <>
              <p className="text-xs font-semibold uppercase tracking-wide text-subtext0 mt-4 mb-1">
                Receipts
              </p>
              <ul className="text-sm list-disc pl-5">
                {receipts.map((r) => (
                  <li key={`${r.grn_number}-${r.received_at}`}>
                    {r.grn_number}
                    {r.received_at ? ` · ${r.received_at}` : ""}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      </AdminChrome>
    );
  }

  const rows = queryAll<PoListRow>(
    "SELECT po.id, po.po_number, v.vendor_name, po.status, " +
      "(SELECT COUNT(*) FROM purchase_order_items i WHERE i.po_id = po.id) AS lines " +
      "FROM purchase_orders po JOIN vendors v ON v.id = po.vendor_id " +
      "WHERE po.status IN ('APPROVED', 'PARTIAL_RECEIVED') " +
      "ORDER BY po.po_number;",
  );
  return (
    <AdminChrome title="Receive Stock">
      <section className="px-4 py-3 max-w-3xl">
        <p className="text-sm mb-2 text-subtext0">
          Open purchase orders awaiting receipt.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-sm">
            <thead className="bg-surface0 text-text">
              <tr className="border-b border-surface1">
                <th className="px-3 py-1.5 font-medium text-xs uppercase">PO</th>
                <th className="px-3 py-1.5 font-medium text-xs uppercase">Vendor</th>
                <th className="px-3 py-1.5 font-medium text-xs uppercase">Status</th>
                <th className="px-3 py-1.5 font-medium text-xs uppercase">Lines</th>
                <th className="px-3 py-1.5 w-24"></th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-3 text-center text-subtext0">
                    No purchase orders awaiting receipt.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} className="border-b border-surface0">
                    <td className="px-3 py-1.5">{r.po_number}</td>
                    <td className="px-3 py-1.5">{r.vendor_name}</td>
                    <td className="px-3 py-1.5">{r.status}</td>
                    <td className="px-3 py-1.5">{Number(r.lines)}</td>
                    <td className="px-3 py-1.5">
                      <Link
                        className="text-blue hover:underline font-medium"
                        href={`/pos/receive?po=${encodeURIComponent(r.id)}`}
                      >
                        Receive →
                      </Link>
                    </td>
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
