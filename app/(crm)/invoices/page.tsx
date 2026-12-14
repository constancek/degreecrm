import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { FilterBar } from "@/components/ui/filter-bar";
import { companyScope } from "@/lib/company-scope";
import { formatYmd, initials } from "@/lib/format";
import { INVOICE_STATE_LABEL, INVOICE_STATE_TONE } from "@/lib/invoice-labels";
import { formatCents } from "@/lib/money";
import { listInvoices, type InvoiceFilter } from "@/lib/services/invoices";

export const metadata: Metadata = { title: "Invoices" };

const FILTERS = [
  { key: "unpaid", label: "Open" },
  { key: "draft", label: "Draft" },
  { key: "overdue", label: "Overdue" },
  { key: "partial", label: "Partly paid" },
  { key: "paid", label: "Paid" },
  { key: "void", label: "Void" },
  { key: "all", label: "All" },
];

export default async function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  const { user, current } = await companyScope();
  // Service jobs are invoiced through QuickBooks, from the job itself.
  if (current.kind !== "remodel") redirect("/jobs");
  const sp = await searchParams;
  const q = String(sp.q ?? "");
  const show = String(sp.show ?? "unpaid");
  const filter = (FILTERS.some((f) => f.key === show) ? show : "unpaid") as InvoiceFilter;
  const [rows, every] = await Promise.all([listInvoices(user, { companyId: current.id, filter, q }), listInvoices(user, { companyId: current.id, filter: "all" })]);
  const live = every.filter((i) => i.status === "sent");
  const owed = live.reduce((s, i) => s + i.balanceCents, 0);
  const stats: { label: string; value: string; tone?: string }[] = [
    { label: "Total invoices", value: String(live.length) },
    { label: "Unpaid", value: String(live.filter((i) => i.balanceCents > 0).length), tone: "text-orange-500" },
    { label: "Total amount", value: formatCents(live.reduce((s, i) => s + i.totalCents, 0), { cents: true }) },
    { label: "Outstanding balance", value: formatCents(owed, { cents: true }), tone: "text-emerald-600" },
  ];

  return (
    <div className="w-full px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-3 text-2xl font-medium text-gray-900">
          Invoices <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-sm font-medium text-brand">{every.length}</span>
        </h1>
        <p className="text-sm text-gray-600">Start a new invoice from its job.</p>
      </div>
      <section aria-label="Invoice totals" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((st) => (
          <div key={st.label} className="rounded-lg border border-gray-200 p-5">
            <div className="text-xs font-medium tracking-wide text-gray-500 uppercase">{st.label}</div>
            <div className={`mt-2 text-2xl font-bold tabular-nums ${st.tone ?? "text-gray-900"}`}>{st.value}</div>
          </div>
        ))}
      </section>
      <FilterBar path="/invoices" filters={FILTERS} filter={filter} q={q} placeholder="Search invoice, job, customer" />
      {rows.length === 0 ? (
        <p className="mt-4 rounded-lg border border-gray-200 p-6 text-sm text-gray-600">{q ? `No invoices match “${q}”.` : "No invoices here."}</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-[11px] font-semibold tracking-wide text-gray-600 uppercase">
              <tr>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Job</th>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3 text-right">Amount</th>
                <th className="px-4 py-3 text-right">Paid</th>
                <th className="px-4 py-3 text-right">Balance</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {rows.map((i) => (
                <tr key={i.id} className="hover:bg-gray-50/70">
                  <td className="px-4 py-4">
                    <Badge label={INVOICE_STATE_LABEL[i.state]} tone={INVOICE_STATE_TONE[i.state]} />
                  </td>
                  <td className="px-4 py-4">
                    {i.job.customer && (
                      <span className="flex items-center gap-2">
                        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[11px] font-semibold text-brand">
                          {initials(i.job.customer.name)}
                        </span>
                        {i.job.customer.name}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-4">
                    <Link href={`/jobs/${i.jobId}`} className="hover:underline">
                      {i.job.title}
                    </Link>
                    <div className="text-xs text-gray-500">{i.job.number}</div>
                  </td>
                  <td className="px-4 py-4">
                    <Link href={`/invoices/${i.id}`} className="font-medium whitespace-nowrap text-brand hover:underline">
                      {i.number}
                    </Link>
                    {i.title && <div className="text-xs text-gray-500">{i.title}</div>}
                  </td>
                  <td className="px-4 py-4 text-right tabular-nums">{formatCents(i.totalCents, { cents: true })}</td>
                  <td className="px-4 py-4 text-right tabular-nums">{formatCents(i.paidCents, { cents: true })}</td>
                  <td className="px-4 py-4 text-right text-emerald-600 tabular-nums">{i.status === "sent" ? formatCents(i.balanceCents, { cents: true }) : ""}</td>
                  <td className="px-4 py-4 whitespace-nowrap text-gray-600">
                    {formatYmd(i.issuedOn)}
                    <div className="text-xs text-gray-500">due {formatYmd(i.dueOn)}</div>
                  </td>
                  <td className="px-4 py-4 text-right">
                    <Link href={`/invoices/${i.id}`} className="rounded-md border border-brand/20 bg-brand/5 px-4 py-1.5 text-brand hover:bg-brand/10" aria-label={`View ${i.number}`}>
                      View
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
