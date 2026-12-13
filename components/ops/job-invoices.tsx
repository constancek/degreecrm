import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { NewInvoiceButton } from "@/app/(crm)/invoices/[id]/invoice-parts";
import { formatYmd } from "@/lib/format";
import { INVOICE_STATE_LABEL, INVOICE_STATE_TONE } from "@/lib/invoice-labels";
import { formatCents } from "@/lib/money";
import type { InvoiceView, contractSummary } from "@/lib/services/invoices";

const usd = (c: number) => formatCents(c, { cents: true });

/** A remodel job's invoices, with how much of the contract is billed and received. */
export function JobInvoices({ jobId, invoices, sums }: { jobId: string; invoices: InvoiceView[]; sums: ReturnType<typeof contractSummary> }) {
  return (
    <section className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Invoices</h2>
        <NewInvoiceButton jobId={jobId} />
      </div>
      {invoices.length === 0 ? (
        <p className="mt-2 text-sm text-gray-600">Nothing billed yet.</p>
      ) : (
        <>
          <ul className="mt-2 divide-y text-sm">
            {invoices.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <Link href={`/invoices/${i.id}`} className="font-medium text-brand hover:underline">
                  {i.number}
                </Link>
                <Badge label={INVOICE_STATE_LABEL[i.state]} tone={INVOICE_STATE_TONE[i.state]} />
                <span className="text-gray-600">due {formatYmd(i.dueOn)}</span>
                <span className="ml-auto tabular-nums">{usd(i.totalCents)}</span>
              </li>
            ))}
          </ul>
          <p className="mt-2 border-t pt-2 text-sm text-gray-600">
            Billed {usd(sums.billedCents)}, received {usd(sums.receivedCents)}, owed {usd(sums.owedCents)}.
            {sums.contractCents > 0 && (sums.toBillCents >= 0 ? ` ${usd(sums.toBillCents)} of the contract isn't billed yet.` : ` Billed ${usd(-sums.toBillCents)} more than the contract price.`)}
          </p>
        </>
      )}
    </section>
  );
}
