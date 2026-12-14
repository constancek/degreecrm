import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { FilterBar } from "@/components/ui/filter-bar";
import { companyScope } from "@/lib/company-scope";
import { formatYmd, initials } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { QUOTE_STATUS_LABEL, QUOTE_STATUS_TONE } from "@/lib/quote-math";
import { listCustomers } from "@/lib/services/customers";
import { listQuoteTemplates, listQuotes, type QuoteFilter } from "@/lib/services/quotes";
import { newQuoteAction } from "../quote-actions";
import { NewQuote } from "./new-quote";

export const metadata: Metadata = { title: "Proposals" };

const FILTERS = [
  { key: "all", label: "All" },
  { key: "open", label: "Open" },
  { key: "draft", label: "Draft" },
  { key: "sent", label: "Pending" },
  { key: "accepted", label: "Approved" },
  { key: "rejected", label: "Rejected" },
  { key: "archived", label: "Archived" },
];

export default async function QuotesPage({ searchParams }: PageProps<"/quotes">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/pipeline");
  const sp = await searchParams;
  const q = String(sp.q ?? "");
  const show = String(sp.show ?? "all");
  const filter = (FILTERS.some((f) => f.key === show) ? show : "all") as QuoteFilter;
  const [rows, customers, templates] = await Promise.all([
    listQuotes(user, { companyId: current.id, filter, q }),
    listCustomers(user, { companyKind: "remodel", companyId: current.id }),
    listQuoteTemplates(user, current.id),
  ]);
  return (
    <div className="w-full space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-3 text-3xl font-semibold tracking-tight">
          Proposals <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-sm font-semibold text-brand">{rows.length}</span>
        </h1>
        <div className="flex flex-wrap gap-2">
          <Link href="/quotes/templates" className="btn-secondary">
            Templates
          </Link>
          <Link href="/quotes/products" className="btn-secondary">
            Products / Services
          </Link>
          <NewQuote
            action={newQuoteAction.bind(null, current.id)}
            defaultOpen={sp.new === "1"}
            customers={customers.map((c) => ({ id: c.id, name: c.name, detail: [c.properties[0]?.street, c.phone && formatPhone(c.phone), c.email].filter(Boolean).join(" · ") }))}
            templates={templates.filter((t) => t.active).map((t) => ({ id: t.id, name: t.name, isDefault: t.isDefault }))}
          />
        </div>
      </div>
      <FilterBar path="/quotes" filters={FILTERS} filter={filter} q={q} placeholder="Search proposals…" />
      {rows.length === 0 ? (
        <p className="rounded-lg border border-gray-200 bg-white p-6 text-center text-gray-600">{q || filter !== "all" ? "No proposals match." : "No proposals yet. Start one with + New Proposal, or from a deal in the sales pipeline."}</p>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-xs tracking-wide text-gray-500 uppercase">
              <tr>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Proposal</th>
                <th className="px-4 py-3 font-medium">Address</th>
                <th className="px-4 py-3 text-right font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Date</th>
                <th className="px-4 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((r) => {
                const c = r.job.customer;
                const amount = r.status === "accepted" ? (r.acceptedTotalCents ?? r.totals.totalCents) : r.totals.totalCents;
                return (
                  <tr key={r.id} className="hover:bg-gray-50">
                    <td className="px-4 py-3">
                      <Badge label={r.expired ? "Expired" : QUOTE_STATUS_LABEL[r.status]} tone={r.expired ? "bg-amber-100 text-amber-800" : QUOTE_STATUS_TONE[r.status]} />
                    </td>
                    <td className="px-4 py-3">
                      <span className="flex items-center gap-2">
                        <span className="flex size-8 items-center justify-center rounded-full bg-brand/10 text-xs font-semibold text-brand">{initials(c?.name ?? "?")}</span>
                        {c ? (
                          <Link href={`/customers/${c.id}`} className="font-medium text-gray-900 hover:underline">
                            {c.name}
                          </Link>
                        ) : (
                          "—"
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/quotes/${r.id}`} className="font-semibold text-gray-900 hover:underline">
                        {r.displayName || r.job.title}
                      </Link>
                      <span className="block text-xs text-gray-500">{r.number}</span>
                    </td>
                    <td className="max-w-56 truncate px-4 py-3 text-gray-700">{r.job.property ? `${r.job.property.street}, ${r.job.property.city}` : "—"}</td>
                    <td className={`px-4 py-3 text-right font-mono ${amount > 0 ? "text-emerald-600" : "text-gray-500"}`}>{formatCents(amount, { cents: true })}</td>
                    <td className="px-4 py-3 text-gray-700">{formatYmd((r.sentAt ?? r.createdAt).toISOString().slice(0, 10), new Date(0))}</td>
                    <td className="px-4 py-3 text-right">
                      <Link href={`/quotes/${r.id}`} className="btn-secondary px-3 py-1 text-xs" aria-label={`View ${r.number}`}>
                        View
                      </Link>
                    </td>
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
