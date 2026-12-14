import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { FilterBar } from "@/components/ui/filter-bar";
import { companyScope } from "@/lib/company-scope";
import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { CHANGE_ORDER_STATUS_LABEL, CHANGE_ORDER_STATUS_TONE } from "@/lib/quote-math";
import { listChangeOrders, type ChangeOrderFilter } from "@/lib/services/change-orders";

export const metadata: Metadata = { title: "Change Orders" };

const FILTERS = [
  { key: "all", label: "All Statuses" },
  { key: "draft", label: "Pending" },
  { key: "sent", label: "Sent" },
  { key: "accepted", label: "Accepted" },
  { key: "cancelled", label: "Cancelled" },
];

export default async function ChangeOrdersPage({ searchParams }: PageProps<"/change-orders">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/pipeline");
  const sp = await searchParams;
  const q = String(sp.q ?? "");
  const show = String(sp.show ?? "all");
  const filter = (FILTERS.some((f) => f.key === show) ? show : "all") as ChangeOrderFilter;
  const rows = await listChangeOrders(user, { companyId: current.id, filter, q });
  return (
    <div className="w-full space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
          Change Orders <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-sm font-semibold text-brand">{rows.length}</span>
        </h1>
        <p className="text-sm text-gray-600">Start one from an approved proposal (Proposals → open it → New change order).</p>
      </div>
      <FilterBar path="/change-orders" filters={FILTERS} filter={filter} q={q} placeholder="Search change orders…" />
      {rows.length === 0 ? (
        <p className="rounded-lg border border-gray-200 bg-white p-6 text-center text-gray-600">{q || filter !== "all" ? "No change orders match." : "No change orders yet."}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs tracking-wide text-gray-500 uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Change order</th>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Proposal</th>
                <th className="px-4 py-3 font-medium">Deal</th>
                <th className="px-4 py-3 text-right font-medium">Total</th>
                <th className="px-4 py-3 font-medium">Date created</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r) => {
                const total = r.status === "accepted" ? (r.acceptedTotalCents ?? r.totals.totalCents) : r.totals.totalCents;
                return (
                  <tr key={r.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <Badge label={CHANGE_ORDER_STATUS_LABEL[r.status]} tone={CHANGE_ORDER_STATUS_TONE[r.status]} />
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/change-orders/${r.id}`} className="font-semibold text-gray-900 hover:underline">
                        {r.number}
                      </Link>
                      {r.title && <span className="block text-xs text-gray-500">{r.title}</span>}
                    </td>
                    <td className="px-4 py-3">
                      {r.job.customer ? (
                        <Link href={`/customers/${r.job.customer.id}`} className="text-gray-900 hover:underline">
                          {r.job.customer.name}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/quotes/${r.quoteId}`} className="text-brand hover:underline">
                        {r.quote.number}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-gray-700">{r.job.deal ? <Link href={`/sales/${r.job.deal.id}`} className="hover:underline">{DEAL_STAGE_LABEL[r.job.deal.stage]}</Link> : "—"}</td>
                    <td className={`px-4 py-3 text-right font-mono ${total < 0 ? "text-emerald-700" : "text-gray-900"}`}>{formatCents(total, { cents: true })}</td>
                    <td className="px-4 py-3 text-gray-700">{formatYmd(r.createdAt.toISOString().slice(0, 10), new Date(0))}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
