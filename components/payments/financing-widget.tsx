import { formatCents } from "@/lib/money";

/** "Financing available" on a proposal (DripJobs' Acorn widget). The estimate is labeled as one. */
export function FinancingWidget({ href, offer }: { href: string; offer: { estimate: { monthlyCents: number; aprBps: number; months: number } | null; text: string } }) {
  return (
    <section aria-label="Financing" className="flex flex-wrap items-center justify-between gap-3 rounded-md border bg-white p-4">
      <div>
        <h2 className="text-lg font-semibold">{offer.estimate ? `Pay over time, from ${formatCents(offer.estimate.monthlyCents, { cents: true })}/month` : "Financing available"}</h2>
        {offer.estimate && (
          <p className="text-xs text-gray-500">
            Estimate at {(offer.estimate.aprBps / 100).toFixed(2)}% APR for {offer.estimate.months} months. Your actual rate and terms come from the lender.
          </p>
        )}
        <p className="text-sm text-gray-600">Through Acorn Finance.</p>
        {offer.text && <p className="mt-1 whitespace-pre-line text-sm">{offer.text}</p>}
      </div>
      <a className="btn-primary" href={href} target="_blank" rel="noopener">
        Check my rate
      </a>
    </section>
  );
}
