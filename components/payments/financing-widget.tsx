import { formatCents } from "@/lib/money";

/** "Affordable payments" on a proposal (DripJobs' Acorn card, in Your Investment). The estimate is labeled as one. */
export function FinancingWidget({ href, offer }: { href: string; offer: { estimate: { monthlyCents: number; aprBps: number; months: number } | null; text: string } }) {
  const check = (t: string) => (
    <li className="flex items-center gap-2">
      <svg viewBox="0 0 20 20" className="size-4 shrink-0 text-emerald-500" fill="currentColor" aria-hidden>
        <path d="M10 1.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zm3.9 6.3-4.6 4.9a.8.8 0 0 1-1.1 0L6.1 10.6a.8.8 0 1 1 1.1-1.1l1.5 1.5 4-4.3a.8.8 0 1 1 1.2 1.1z" />
      </svg>
      {t}
    </li>
  );
  return (
    <section aria-label="Financing" className="overflow-hidden rounded-xl border border-gray-200 bg-white text-center">
      <p className="bg-emerald-500 py-3 text-sm font-medium tracking-[0.2em] text-white uppercase">Affordable payments</p>
      <div className="space-y-3 px-4 py-4">
        <div>
          <h2 className="text-xl text-gray-800">
            {offer.estimate ? (
              <>
                From <span className="font-semibold text-emerald-600">{formatCents(offer.estimate.monthlyCents)}</span>/month
              </>
            ) : (
              "Financing available"
            )}
          </h2>
          <p className="text-xs font-medium text-gray-700">Checking offers will not impact your credit score</p>
        </div>
        <ul className="space-y-1.5 text-left text-sm text-gray-600">
          {check("No credit impact to check rates")}
          {check("Instant approval decision")}
          {check("Multiple lenders compete for you")}
        </ul>
        {offer.text && <p className="text-left text-sm whitespace-pre-line text-gray-600">{offer.text}</p>}
        <a className="flex items-center justify-center gap-2 rounded-lg bg-emerald-500 py-2.5 font-semibold text-white shadow-sm hover:bg-emerald-600" href={href} target="_blank" rel="noopener">
          <svg viewBox="0 0 20 20" className="size-4" fill="currentColor" aria-hidden>
            <path d="M11.3 1.5 3.5 11.2h5.2l-1 7.3 7.8-9.7h-5.2z" />
          </svg>
          Check My Rate
        </a>
        <p className="text-xs text-gray-400">
          Powered by <span className="font-semibold text-gray-600">Acorn Finance</span>
        </p>
        {offer.estimate && (
          <p className="text-[11px] leading-snug text-gray-400">
            Estimate at {(offer.estimate.aprBps / 100).toFixed(2)}% APR for {offer.estimate.months} months. Your actual rate and terms come from the lender.
          </p>
        )}
      </div>
    </section>
  );
}
