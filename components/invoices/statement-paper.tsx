import { formatYmd } from "@/lib/format";
import { INVOICE_STATE_LABEL } from "@/lib/invoice-labels";
import { formatCents } from "@/lib/money";
import type { StatementView } from "@/lib/services/statements";

const usd = (c: number) => formatCents(c, { cents: true });

/** A statement on screen: the customer's link (`customer`: invoice numbers open their invoice links) and the office preview. */
export function StatementPaper({ st, customer = false }: { st: StatementView; customer?: boolean }) {
  return (
    <section aria-label="Statement" className="card p-5 text-sm sm:p-8">
      <div className="flex flex-wrap justify-between gap-4">
        <div>
          <div className="text-lg font-semibold" style={{ color: st.company.color }}>
            {st.company.name}
          </div>
          <div className="mt-1 font-medium">Statement for {st.customer.name}</div>
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 sm:text-right">
          <dt className="text-gray-600">Date</dt>
          <dd>{formatYmd(st.asOf)}</dd>
          <dt className="text-gray-600">{st.kind === "range" ? "Period" : "Shows"}</dt>
          <dd>{st.kind === "range" ? `${formatYmd(st.fromOn!)} to ${formatYmd(st.toOn!)}` : "Open invoices"}</dd>
        </dl>
      </div>
      {st.rows.length === 0 ? (
        <p className="mt-6 text-gray-600">{st.kind === "range" ? "No invoices in this period." : "No open invoices. Thank you!"}</p>
      ) : (
        <div className="mt-6 overflow-x-auto">
          <table className="w-full">
            <thead className="text-left text-xs text-gray-600">
              <tr>
                <th className="py-2 pr-3 font-medium">Invoice</th>
                <th className="py-2 pr-3 font-medium">Due</th>
                <th className="hidden py-2 pr-3 text-right font-medium sm:table-cell">Amount</th>
                <th className="hidden py-2 pr-3 text-right font-medium sm:table-cell">Paid</th>
                <th className="py-2 text-right font-medium">Balance</th>
              </tr>
            </thead>
            <tbody className="divide-y border-y">
              {st.rows.map((r) => (
                <tr key={r.id}>
                  <td className="py-2 pr-3">
                    {customer ? (
                      <a href={r.link} className="font-medium underline">
                        {r.number}
                      </a>
                    ) : (
                      <span className="font-medium">{r.number}</span>
                    )}
                    <div className="text-xs text-gray-600">{r.title}</div>
                  </td>
                  <td className={`py-2 pr-3 whitespace-nowrap ${r.state === "overdue" ? "font-semibold text-red-700" : ""}`}>
                    {formatYmd(r.dueOn)}
                    {r.state === "overdue" ? " (past due)" : r.state === "paid" ? ` (${INVOICE_STATE_LABEL.paid.toLowerCase()})` : ""}
                  </td>
                  <td className="hidden py-2 pr-3 text-right tabular-nums sm:table-cell">{usd(r.totalCents)}</td>
                  <td className="hidden py-2 pr-3 text-right tabular-nums sm:table-cell">{usd(r.paidCents)}</td>
                  <td className="py-2 text-right tabular-nums">{usd(r.balanceCents)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <dl className="mt-4 ml-auto max-w-xs space-y-1">
        <div className="flex justify-between gap-4">
          <dt>Invoiced</dt>
          <dd className="tabular-nums">{usd(st.totals.billedCents)}</dd>
        </div>
        <div className="flex justify-between gap-4">
          <dt>Paid</dt>
          <dd className="tabular-nums">-{usd(st.totals.paidCents)}</dd>
        </div>
        <div className="flex justify-between gap-4 border-t pt-2 text-base font-semibold">
          <dt>Balance due</dt>
          <dd className="tabular-nums" data-testid="statement-balance">
            {usd(st.totals.balanceCents)}
          </dd>
        </div>
      </dl>
    </section>
  );
}
