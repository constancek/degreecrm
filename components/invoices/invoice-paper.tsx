import { formatYmd } from "@/lib/format";
import { PAY_METHOD_LABEL } from "@/lib/invoice-labels";
import { formatCents, lineTotalCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import type { InvoiceView } from "@/lib/services/invoices";

const usd = (c: number) => formatCents(c, { cents: true });

/** The invoice as the customer sees it. Used on their private link and, once it can't be edited, in the office. */
export function InvoicePaper({ inv }: { inv: InvoiceView }) {
  const p = inv.job.property;
  return (
    <section className="card p-5 text-sm sm:p-8" aria-label={`Invoice ${inv.number}`}>
      <div className="flex flex-wrap justify-between gap-4">
        <div>
          <div className="text-lg font-semibold" style={{ color: inv.company.color }}>
            {inv.company.name}
          </div>
          {inv.company.phone && (
            <a href={`tel:${inv.company.phone}`} className="text-gray-600 underline">
              {formatPhone(inv.company.phone)}
            </a>
          )}
        </div>
        <dl className="grid grid-cols-[auto_auto] gap-x-4 gap-y-0.5 sm:text-right">
          <dt className="text-gray-600">Invoice</dt>
          <dd className="font-medium">{inv.number}</dd>
          <dt className="text-gray-600">Date</dt>
          <dd>{formatYmd(inv.issuedOn)}</dd>
          <dt className="text-gray-600">Due</dt>
          <dd className={inv.state === "overdue" ? "font-semibold text-red-700" : ""}>{formatYmd(inv.dueOn)}</dd>
        </dl>
      </div>
      <div className="mt-6">
        <div className="font-medium">{inv.job.customer?.name}</div>
        {p && (
          <div className="text-gray-600">
            {p.street}, {p.city}, {p.state} {p.zip}
          </div>
        )}
        {inv.title && <div className="mt-2">{inv.title}</div>}
      </div>
      <ul className="mt-6 divide-y border-y">
        {inv.items.map((i) => (
          <li key={i.id} className="flex justify-between gap-4 py-3">
            <div className="min-w-0">
              <div className="break-words whitespace-pre-line">{i.description}</div>
              {i.details && <div className="mt-1 break-words whitespace-pre-line text-gray-600">{i.details}</div>}
              {i.qty !== 1 && (
                <div className="text-gray-500">
                  {i.qty} at {usd(i.unitCents)}
                </div>
              )}
            </div>
            <div className="tabular-nums">{usd(lineTotalCents(i))}</div>
          </li>
        ))}
      </ul>
      <dl className="mt-3 space-y-1">
        {inv.taxCents > 0 && (
          <>
            <Row k="Subtotal" v={usd(inv.subtotalCents)} />
            <Row k="Sales tax" v={usd(inv.taxCents)} />
          </>
        )}
        <Row k="Total" v={usd(inv.totalCents)} bold />
        {inv.payments.map((x) => (
          <Row key={x.id} k={`Received ${formatYmd(x.paidOn)} (${PAY_METHOD_LABEL[x.method]})`} v={`-${usd(x.amountCents)}`} />
        ))}
        {inv.status !== "void" && (
          <div className="border-t pt-2 text-base">
            <Row k="Amount due" v={usd(inv.balanceCents)} bold />
          </div>
        )}
      </dl>
      {inv.notes && <p className="mt-6 break-words whitespace-pre-line text-gray-700">{inv.notes}</p>}
      {inv.company.payInstructions && inv.balanceCents > 0 && (
        <div className="mt-6 rounded-md bg-gray-50 p-4">
          <h2 className="font-semibold">How to pay</h2>
          <p className="mt-1 break-words whitespace-pre-line">{inv.company.payInstructions}</p>
        </div>
      )}
    </section>
  );
}
const Row = ({ k, v, bold }: { k: string; v: string; bold?: boolean }) => (
  <div className={`flex justify-between gap-4 ${bold ? "font-semibold" : ""}`}>
    <dt>{k}</dt>
    <dd className="tabular-nums">{v}</dd>
  </div>
);
