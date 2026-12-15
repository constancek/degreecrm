import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { companyScope } from "@/lib/company-scope";
import { JOB_STATUS_LABEL, JOB_STATUS_TONE } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import { easternYmd } from "@/lib/services/dispatch";
import { jobCosting, seesJobCosting } from "@/lib/services/reports";

export const metadata: Metadata = { title: "Job costing" };

const money = (c: number) => formatCents(c);
const marginTone = (m: number | null) => (m === null ? "text-gray-500" : m < 0 ? "font-semibold text-red-700" : m < 20 ? "font-semibold text-amber-700" : "text-emerald-700");

/** Owner: what each live job has cost so far against its price, worst margin first. */
export default async function JobCostingPage() {
  const { user, current } = await companyScope();
  if (!(await seesJobCosting(user, current.id))) redirect("/home");
  const r = await jobCosting(user, current.id, easternYmd(new Date()));

  return (
    <div className="w-full space-y-5 p-4 sm:p-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Job costing</h1>
        <p className="text-sm text-gray-500">
          Live jobs and jobs finished in the last 90 days: price against materials (purchase orders), crew work and other costs logged so far. Worst margin first. Costs come from each job&apos;s Purchase orders, Crew work and Other costs tabs.
        </p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["Price", money(r.priceCents)],
          ["Costs so far", money(r.costCents)],
          ["Profit so far", money(r.profitCents)],
          ["Margin", r.marginPercent === null ? "—" : `${r.marginPercent}%`],
        ].map(([label, value]) => (
          <div key={label} className="card p-4">
            <div className="text-sm text-gray-500">{label}</div>
            <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
          </div>
        ))}
      </div>
      {r.rows.length === 0 ? (
        <p className="card p-6 text-center text-gray-500">No live jobs.</p>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-500">
              <tr>
                <th className="px-4 py-2">Job</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2 text-right">Price</th>
                <th className="px-4 py-2 text-right">Materials</th>
                <th className="px-4 py-2 text-right">Crew</th>
                <th className="px-4 py-2 text-right">Other</th>
                <th className="px-4 py-2 text-right">Profit</th>
                <th className="px-4 py-2 text-right">Margin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {r.rows.map((j) => {
                const overBudget = j.budgetCents > 0 && j.materialsCents > j.budgetCents;
                return (
                  <tr key={j.id}>
                    <td className="px-4 py-3">
                      <Link href={`/jobs/${j.id}`} className="font-medium text-brand hover:underline">
                        {j.name}
                      </Link>
                      <div className="text-xs text-gray-500">{[j.number, j.customer].filter(Boolean).join(", ")}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge label={JOB_STATUS_LABEL[j.status]} tone={JOB_STATUS_TONE[j.status]} />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{j.priceCents ? money(j.priceCents) : <span className="text-amber-700">No price</span>}</td>
                    <td className={`px-4 py-3 text-right tabular-nums ${overBudget ? "font-semibold text-red-700" : ""}`} title={j.budgetCents ? `Budget ${money(j.budgetCents)}` : undefined}>
                      {money(j.materialsCents)}
                      {overBudget && <span className="block text-xs font-normal">over {money(j.budgetCents)} budget</span>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{money(j.laborCents)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{money(j.otherCents)}</td>
                    <td className={`px-4 py-3 text-right tabular-nums ${j.profitCents < 0 ? "font-semibold text-red-700" : ""}`}>{money(j.profitCents)}</td>
                    <td className={`px-4 py-3 text-right tabular-nums ${marginTone(j.marginPercent)}`}>{j.marginPercent === null ? "—" : `${j.marginPercent}%`}</td>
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
