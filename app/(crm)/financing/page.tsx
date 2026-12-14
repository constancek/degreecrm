import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { formatCents } from "@/lib/money";
import { financingList } from "@/lib/services/online-payments";

export const metadata: Metadata = { title: "Financing" };

const STATUS: Record<string, string> = { opened: "Opened Check my rate", applied: "Applied", approved: "Approved", declined: "Declined", funded: "Funded", update: "Update" };
const when = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }).format(d);

/** Bulldog's Financing list (DripJobs Financing): customers who opened Acorn financing, with Acorn's latest status. */
export default async function FinancingPage() {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/home");
  const rows = await financingList(user, current.id);
  return (
    <main className="space-y-4 p-4 sm:p-6">
      <h1 className="text-2xl font-semibold">Financing</h1>
      <p className="max-w-2xl text-sm text-gray-600">
        Customers who pressed &quot;Check my rate&quot; on a proposal, and the status Acorn Finance emailed. Acorn&apos;s emails reach the app when they&apos;re forwarded to the financing address; turn the widget on in Settings -&gt; Payments.
      </p>
      {rows.length === 0 ? (
        <p className="card p-4 text-sm text-gray-600">No financing yet.</p>
      ) : (
        <table className="w-full border text-sm">
          <thead className="bg-gray-50 text-left">
            <tr>
              <th className="p-2">Customer</th>
              <th className="p-2">Job</th>
              <th className="p-2">Status</th>
              <th className="p-2">Amount</th>
              <th className="p-2">Opened</th>
              <th className="p-2">Last update</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r, i) => (
              <tr key={i}>
                <td className="p-2">{r.customer ? <Link href={`/customers/${r.customer.id}`}>{r.customer.name}</Link> : "Unknown"}</td>
                <td className="p-2">{r.job ? <Link href={r.quoteId ? `/quotes/${r.quoteId}` : `/jobs/${r.job.id}`}>{r.job.title}</Link> : ""}</td>
                <td className="p-2">{STATUS[r.status] ?? r.status}</td>
                <td className="p-2 tabular-nums">{r.amountDollars != null ? formatCents(Math.round(r.amountDollars * 100)) : ""}</td>
                <td className="p-2">{r.opened ? when(r.opened) : ""}</td>
                <td className="p-2">{when(r.at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
