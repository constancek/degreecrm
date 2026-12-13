import { formatCents } from "@/lib/money";
import type { JobCosts } from "@/lib/services/work";

/** Price, what it has cost so far, and what's left. */
export function JobCostCard({ costs, priceLabel }: { costs: JobCosts; priceLabel: string }) {
  const loss = costs.profitCents < 0;
  const rows = [
    ["Materials on purchase orders", costs.materialsCents],
    ["Crew work", costs.laborCents],
    ["Other costs", costs.otherCents],
  ] as const;
  return (
    <section className="card p-4 text-sm">
      <h2 className="font-semibold">Job costs</h2>
      <dl className="mt-2 space-y-1">
        <Row k={priceLabel} v={costs.priceCents ? formatCents(costs.priceCents) : "Not set"} />
        {rows.map(([k, v]) => (
          <Row key={k} k={k} v={formatCents(v, { cents: true })} />
        ))}
        <div className="border-t pt-1">
          <Row k="Cost so far" v={formatCents(costs.costCents, { cents: true })} bold />
        </div>
        {costs.priceCents > 0 && <Row k={loss ? "Over the price by" : "Left after costs"} v={`${formatCents(Math.abs(costs.profitCents), { cents: true })} (${costs.marginPercent}%)`} bold warn={loss} />}
      </dl>
      {costs.unpaidLaborCents > 0 && <p className="mt-2 text-gray-600">{formatCents(costs.unpaidLaborCents, { cents: true })} of the crew work isn&apos;t paid yet.</p>}
    </section>
  );
}
const Row = ({ k, v, bold, warn }: { k: string; v: string; bold?: boolean; warn?: boolean }) => (
  <div className={`flex justify-between gap-3 ${bold ? "font-semibold" : ""} ${warn ? "text-red-700" : ""}`}>
    <dt>{k}</dt>
    <dd className="tabular-nums">{v}</dd>
  </div>
);
