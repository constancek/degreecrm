import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { FilterBar } from "@/components/ui/filter-bar";
import { companyScope } from "@/lib/company-scope";
import { formatYmd } from "@/lib/format";
import { PO_STATUS_LABEL, PO_STATUS_TONE } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import { jobLabel, listPurchaseOrders, openJobsFor, type PoFilter } from "@/lib/services/purchase-orders";
import { NewPoPicker } from "./new-po-picker";

export const metadata: Metadata = { title: "Purchase orders" };

const FILTERS = [
  { key: "open", label: "Open" },
  { key: "draft", label: "Draft" },
  { key: "ordered", label: "Ordered" },
  { key: "partial", label: "Partly received" },
  { key: "received", label: "Received" },
  { key: "unpaid", label: "Unpaid" },
  { key: "all", label: "All" },
];

export default async function PurchaseOrdersPage({ searchParams }: PageProps<"/purchase-orders">) {
  const { user, current } = await companyScope();
  const sp = await searchParams;
  const q = String(sp.q ?? "");
  const show = String(sp.show ?? "open");
  const filter = (FILTERS.some((f) => f.key === show) ? show : "open") as PoFilter;
  const [pos, jobs] = await Promise.all([listPurchaseOrders(user, { companyId: current.id, filter, q }), openJobsFor(user, current.id)]);
  const total = pos.reduce((s, p) => s + p.totalCents, 0);
  const unpaid = pos.filter((p) => !p.paid).reduce((s, p) => s + p.totalCents, 0);

  return (
    <div className="mx-auto w-full max-w-6xl p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Purchase orders</h1>
          <p className="text-sm text-gray-600">Materials for each {current.shortName} job. Internal only: nothing is sent to vendors.</p>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/vendors" className="btn-secondary">
            By vendor
          </Link>
          <NewPoPicker jobs={jobs} />
        </div>
      </div>
      <FilterBar path="/purchase-orders" filters={FILTERS} filter={filter} q={q} placeholder="Search PO, vendor, job, item" />
      {pos.length === 0 ? (
        <p className="card mt-4 p-6 text-sm text-gray-600">{q ? `No purchase orders match “${q}”.` : "No purchase orders here."}</p>
      ) : (
        <div className="card mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">PO</th>
                <th className="px-4 py-2 font-medium">Job</th>
                <th className="px-4 py-2 font-medium">Vendor</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Expected</th>
                <th className="px-4 py-2 text-right font-medium">Total</th>
                <th className="px-4 py-2 font-medium">Paid</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {pos.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3">
                    <Link href={`/purchase-orders/${p.id}`} className="font-medium text-brand hover:underline">
                      {p.number}
                    </Link>
                    <div className="text-xs whitespace-nowrap text-gray-500">
                      {p.items.length} {p.items.length === 1 ? "item" : "items"}
                      {p.openItems ? `, ${p.openItems} not here yet` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/jobs/${p.jobId}`} className="hover:underline">
                      {jobLabel(p.job)}
                    </Link>
                    <div className="text-xs text-gray-500">{p.job.number}</div>
                  </td>
                  <td className="px-4 py-3">{p.vendor}</td>
                  <td className="px-4 py-3">
                    <Badge label={PO_STATUS_LABEL[p.status]} tone={PO_STATUS_TONE[p.status]} />
                  </td>
                  <td className={`px-4 py-3 whitespace-nowrap ${p.late ? "font-medium text-red-700" : "text-gray-600"}`}>
                    {formatYmd(p.expectedOn)}
                    {p.late ? " (late)" : ""}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatCents(p.totalCents, { cents: true })}</td>
                  <td className={`px-4 py-3 ${p.paid ? "text-green-800" : "text-gray-500"}`}>{p.status === "cancelled" ? "" : p.paid ? "Paid" : "Unpaid"}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t">
              <tr>
                <td colSpan={5} className="px-4 py-2 text-right text-gray-600">
                  Total shown ({formatCents(unpaid, { cents: true })} unpaid)
                </td>
                <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatCents(total, { cents: true })}</td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
