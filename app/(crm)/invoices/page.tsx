import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { FilterBar } from "@/components/ui/filter-bar";
import { companyScope } from "@/lib/company-scope";
import { formatYmd, initials } from "@/lib/format";
import { INVOICE_STATE_LABEL, INVOICE_STATE_TONE } from "@/lib/invoice-labels";
import { formatCents } from "@/lib/money";
import { invoiceJobChoices, invoiceSalespeople, invoicesToReceive, listInvoices } from "@/lib/services/invoices";
import { easternYmd } from "@/lib/services/dispatch";
import { FormDialog } from "@/components/ui/form-dialog";
import { appSettingsOf } from "@/lib/services/app-settings";
import { PaymentFields } from "@/components/invoices/payment-fields";
import { newInvoiceAction, receivePaymentAction } from "../invoice-actions";
import { INVOICE_FILTERS as FILTERS, invoiceListOptions } from "./list-options";
import { NewInvoiceFields } from "./new-invoice-fields";

export const metadata: Metadata = { title: "Invoices" };


export default async function InvoicesPage({ searchParams }: PageProps<"/invoices">) {
  const { user, current } = await companyScope();
  // Service jobs are invoiced through QuickBooks, from the job itself.
  if (current.kind !== "remodel") redirect("/jobs");
  const sp = await searchParams;
  const { filter, q, amount } = invoiceListOptions(sp);
  const [rows, every, receivable, jobs, salespeople] = await Promise.all([
    listInvoices(user, { companyId: current.id, filter, q, amount }),
    listInvoices(user, { companyId: current.id, filter: "all" }),
    invoicesToReceive(user, current.id),
    invoiceJobChoices(user, current.id),
    invoiceSalespeople(user, current.id),
  ]);
  const here = new URLSearchParams(Object.entries({ show: filter === "unpaid" ? "" : filter, q, by: amount?.field ?? "", op: amount?.op ?? "", amt: amount ? (amount.cents / 100).toFixed(2) : "" }).filter(([, v]) => v));
  const sum = (k: "totalCents" | "paidCents" | "balanceCents") => rows.reduce((t, i) => t + (k === "balanceCents" && i.status !== "sent" ? 0 : i[k]), 0);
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
        <div className="flex flex-wrap items-center gap-2">
          <FormDialog button="+ New invoice" className="btn-primary" title="Create new invoice" submit="Next step" wide action={newInvoiceAction.bind(null, current.id)}>
            <NewInvoiceFields jobs={jobs} salespeople={salespeople} me={user.id} />
          </FormDialog>
          <div role="group" aria-label="Actions" className="flex flex-wrap gap-2">
            <a href={`/invoices/export${here.size ? `?${here}` : ""}`} className="btn-secondary">
              Export invoices
            </a>
            <Link href="/invoices?show=overdue" className="btn-secondary">
              View late invoices
            </Link>
            {receivable.length > 0 && (
              <FormDialog button="Receive payment" title="Receive payment" submit="Record payment" action={receivePaymentAction}>
                <PaymentFields today={easternYmd(new Date())} invoices={receivable} methods={(await appSettingsOf(current.id)).payMethods} />
              </FormDialog>
            )}
          </div>
        </div>
      </div>
      <section aria-label="Invoice totals" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((st) => (
          <div key={st.label} className="rounded-lg border border-gray-200 p-5">
            <div className="text-xs font-medium text-gray-500">{st.label}</div>
            <div className={`mt-2 text-2xl font-bold tabular-nums ${st.tone ?? "text-gray-900"}`}>{st.value}</div>
          </div>
        ))}
      </section>
      <FilterBar path="/invoices" filters={FILTERS} filter={filter} q={q} placeholder="Search invoice, job, customer" />
      <form action="/invoices" aria-label="Amount filter" className="mt-3 flex flex-wrap items-end gap-2 text-sm">
        {filter !== "unpaid" && <input type="hidden" name="show" value={filter} />}
        {q && <input type="hidden" name="q" value={q} />}
        <label>
          <span className="label">Type</span>
          <select name="by" className="input py-1.5" defaultValue={amount?.field ?? "amount"}>
            <option value="amount">Amount</option>
            <option value="paid">Paid</option>
            <option value="balance">Balance</option>
          </select>
        </label>
        <label>
          <span className="label">Is</span>
          <select name="op" className="input py-1.5" defaultValue={amount?.op ?? "eq"}>
            <option value="eq">=</option>
            <option value="lt">&lt;</option>
            <option value="gt">&gt;</option>
          </select>
        </label>
        <label>
          <span className="label">Dollars</span>
          <input name="amt" inputMode="decimal" className="input w-32 py-1.5" defaultValue={amount ? (amount.cents / 100).toFixed(2) : ""} />
        </label>
        <button className="btn-secondary">Search</button>
        {amount && (
          <Link href={`/invoices${filter !== "unpaid" || q ? `?${new URLSearchParams(Object.entries({ show: filter === "unpaid" ? "" : filter, q }).filter(([, v]) => v))}` : ""}`} className="btn-secondary">
            Clear
          </Link>
        )}
      </form>
      {rows.length === 0 ? (
        <p className="mt-4 rounded-lg border border-gray-200 p-6 text-sm text-gray-600">{q ? `No invoices match “${q}”.` : "No invoices here."}</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-[11px] font-semibold text-gray-600">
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
                    {i.offlineRequested && <span className="mt-1 block text-xs text-gray-600">Offline requested</span>}
                  </td>
                  <td className="px-4 py-4">
                    {i.job.customer && (
                      <span className="flex items-center gap-2">
                        <span aria-hidden className="flex size-8 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[11px] font-semibold text-brand">
                          {initials(i.job.customer.name)}
                        </span>
                        <Link href={`/customers/${i.job.customer.id}`} className="hover:underline">
                          {i.job.customer.name}
                        </Link>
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
            <tfoot className="border-t-2 border-gray-300 font-semibold">
              <tr aria-label="Totals">
                <td className="px-4 py-3" colSpan={4}>
                  {rows.length} {rows.length === 1 ? "invoice" : "invoices"}
                </td>
                <td className="px-4 py-3 text-right tabular-nums">{formatCents(sum("totalCents"), { cents: true })}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatCents(sum("paidCents"), { cents: true })}</td>
                <td className="px-4 py-3 text-right tabular-nums">{formatCents(sum("balanceCents"), { cents: true })}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
