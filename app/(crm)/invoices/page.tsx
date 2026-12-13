import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { FilterBar } from "@/components/ui/filter-bar";
import { companyScope } from "@/lib/company-scope";
import { formatYmd } from "@/lib/format";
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
  const rows = await listInvoices(user, { companyId: current.id, filter, q });
  const owed = rows.filter((i) => i.status === "sent").reduce((s, i) => s + i.balanceCents, 0);

  return (
    <div className="mx-auto w-full max-w-6xl p-4">
      <h1 className="text-2xl font-semibold tracking-tight">Invoices</h1>
      <p className="text-sm text-gray-600">Start a new invoice from its job.</p>
      <FilterBar path="/invoices" filters={FILTERS} filter={filter} q={q} placeholder="Search invoice, job, customer" />
      {rows.length === 0 ? (
        <p className="card mt-4 p-6 text-sm text-gray-600">{q ? `No invoices match “${q}”.` : "No invoices here."}</p>
      ) : (
        <div className="card mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">Invoice</th>
                <th className="px-4 py-2 font-medium">Job</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Due</th>
                <th className="px-4 py-2 text-right font-medium">Total</th>
                <th className="px-4 py-2 text-right font-medium">Owed</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map((i) => (
                <tr key={i.id}>
                  <td className="px-4 py-3">
                    <Link href={`/invoices/${i.id}`} className="font-medium whitespace-nowrap text-brand hover:underline">
                      {i.number}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    <Link href={`/jobs/${i.jobId}`} className="hover:underline">
                      {i.job.title}
                    </Link>
                    <div className="text-xs text-gray-500">{i.job.customer?.name}</div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge label={INVOICE_STATE_LABEL[i.state]} tone={INVOICE_STATE_TONE[i.state]} />
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-600">{formatYmd(i.dueOn)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatCents(i.totalCents, { cents: true })}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{i.status === "sent" ? formatCents(i.balanceCents, { cents: true }) : ""}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t">
              <tr>
                <td colSpan={5} className="px-4 py-2 text-right text-gray-600">
                  Customers owe
                </td>
                <td className="px-4 py-2 text-right font-semibold tabular-nums">{formatCents(owed, { cents: true })}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
