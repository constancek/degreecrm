// The invoice as the customer sees it in the portal (DripJobs-style): coloured header with the company and invoice
// number, contact / job address / dates, Bill To with the balance, the items, totals and the payments made.

import { IconCard, IconDownload, IconList } from "@/components/portal/icons";
import { Text } from "@/components/quotes/quote-document";
import { PAY_METHOD_LABEL } from "@/lib/invoice-labels";
import { formatCents, formatRate, lineTotalCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { invoicePill } from "@/lib/portal-status";
import type { InvoiceView } from "@/lib/services/invoices";

const usd = (c: number) => formatCents(c, { cents: true });
const dayOf = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${m}/${d}/${y}`;
};

function Fact({ label, children, dark }: { label: string; children: React.ReactNode; dark?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className={`text-[11px] tracking-wide uppercase ${dark ? "text-white/70" : "text-gray-500"}`}>{label}</dt>
      <dd className={`mt-0.5 font-semibold ${dark ? "text-white" : "text-gray-900"}`}>{children}</dd>
    </div>
  );
}

export function InvoiceDocument({ inv, base, logo }: { inv: InvoiceView; base: string; logo: string | null }) {
  const color = inv.company.color;
  const c = inv.job.customer;
  const p = inv.site;
  const address = p ? [p.street, p.unit, p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
  const pill = invoicePill(inv.state, inv.offlineRequested);
  const discounts = inv.adjustments.filter((a) => a.kind === "discount");
  const fees = inv.adjustments.filter((a) => a.kind !== "discount");
  return (
    <article aria-label={`Invoice ${inv.number}`} className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
      <header className="relative overflow-hidden px-5 py-5 text-white sm:px-6" style={{ backgroundColor: color }}>
        <span aria-hidden className="pointer-events-none absolute -top-16 -right-16 size-56 rounded-full bg-white/[0.06]" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            {logo && (
              <span className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-sm">
                {/* eslint-disable-next-line @next/next/no-img-element -- the company's logo */}
                <img src={logo} alt="" className="max-h-full max-w-full object-contain" />
              </span>
            )}
            <div className="text-sm">
              <p className="text-lg font-semibold">{inv.company.name}</p>
              {inv.company.address && <p className="whitespace-pre-line text-white/80">{inv.company.address.replace(/\n/g, ", ")}</p>}
              {inv.company.phone && <p className="text-white/80">{formatPhone(inv.company.phone)}</p>}
            </div>
          </div>
          <div className="sm:text-right">
            <span className="inline-flex rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-gray-800 uppercase">{pill.label}</span>
            <h1 className="mt-1 text-2xl font-bold break-words sm:text-3xl">Invoice #{inv.number}</h1>
            <a href={`${base}/pdf`} className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-white/15 px-2.5 py-1 text-xs font-medium hover:bg-white/25">
              <IconDownload className="size-3.5" /> Download Invoice
            </a>
          </div>
        </div>
        <dl className="relative mt-4 grid grid-cols-1 gap-3 border-t border-white/20 pt-4 text-sm sm:grid-cols-4 sm:gap-4">
          <Fact label="Contact" dark>
            {c?.name ?? "—"}
          </Fact>
          <Fact label="Job address" dark>
            {address || "—"}
          </Fact>
          <Fact label="Date" dark>
            {dayOf(inv.issuedOn)}
          </Fact>
          <Fact label="Due date" dark>
            <span className={inv.state === "overdue" ? "rounded bg-white/20 px-1" : ""}>{dayOf(inv.dueOn)}</span>
          </Fact>
        </dl>
      </header>

      <dl className="grid grid-cols-1 gap-3 border-b border-gray-200 bg-gray-50 px-5 py-4 text-sm sm:grid-cols-4 sm:gap-4 sm:px-6">
        <div className="min-w-0">
          <dt className="text-[11px] tracking-wide text-gray-500 uppercase">Bill to</dt>
          <dd className="mt-0.5">
            <p className="font-semibold text-gray-900">{c?.name}</p>
            {address && <p className="text-gray-600">{address}</p>}
            {c?.email && <p className="text-gray-600">{c.email}</p>}
            {c?.phone && <p className="text-gray-600">{formatPhone(c.phone)}</p>}
          </dd>
        </div>
        <Fact label="Job address">{address || "—"}</Fact>
        <Fact label="Balance">
          <span className="text-lg tabular-nums" data-testid="invoice-balance">
            {usd(inv.balanceCents)}
          </span>
        </Fact>
        <Fact label="Due date">{dayOf(inv.dueOn)}</Fact>
        {inv.salesperson && <Fact label="Salesperson">{inv.salesperson.name}</Fact>}
        {inv.company.showTaxReg && inv.company.taxRegNumber && <Fact label="Tax registration">{inv.company.taxRegNumber}</Fact>}
      </dl>

      <section aria-label="Items" className="px-5 py-5 sm:px-6">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="flex items-center gap-3 text-lg font-semibold text-gray-900">
            <span className="flex size-9 items-center justify-center rounded-lg text-white" style={{ backgroundColor: color }}>
              <IconList />
            </span>
            Items
          </h2>
          {inv.title && <span className="text-sm text-gray-500">{inv.title}</span>}
        </div>
        <ul className="space-y-3">
          {inv.items.map((i) => (
            <li key={i.id} className="rounded-xl border border-gray-200 px-4 py-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold break-words whitespace-pre-line text-gray-900">{i.description}</p>
                  {i.qty !== 1 && <p className="text-xs text-gray-500">{inv.quantityOnly ? `Quantity ${i.qty}` : `${i.qty} at ${usd(i.unitCents)}`}</p>}
                </div>
                {!inv.quantityOnly && <p className="shrink-0 font-semibold text-gray-900 tabular-nums">{usd(lineTotalCents(i))}</p>}
              </div>
              {i.details && (
                <div className="mt-2 border-t border-gray-100 pt-2">
                  <Text>{i.details}</Text>
                </div>
              )}
            </li>
          ))}
          {discounts.map((a) => (
            <li key={a.id} className="flex justify-between gap-3 rounded-xl border border-gray-200 px-4 py-3 font-semibold text-gray-900">
              <span>
                {a.name || "Discount"}
                {a.percentBps != null ? ` (${formatRate(a.percentBps)})` : ""}
              </span>
              <span className="tabular-nums">({usd(a.amountCents)})</span>
            </li>
          ))}
        </ul>
      </section>

      <dl className="ml-auto max-w-sm space-y-2 border-t border-gray-100 px-5 py-4 text-sm sm:px-6">
        <div className="flex justify-between">
          <dt className="text-gray-600">Invoice Amount</dt>
          <dd className="tabular-nums text-gray-700">{usd(inv.subtotalCents - inv.discountCents)}</dd>
        </div>
        {fees.map((a) => (
          <div key={a.id} className="flex justify-between">
            <dt className="text-gray-600">
              {a.name}
              {a.percentBps != null ? ` (${formatRate(a.percentBps)})` : ""}
            </dt>
            <dd className="tabular-nums text-gray-700">{usd(a.amountCents)}</dd>
          </div>
        ))}
        <div className="flex justify-between">
          <dt className="text-gray-600">{inv.taxBps != null ? `Tax (${formatRate(inv.taxBps)})` : "Tax"}</dt>
          <dd className="tabular-nums text-gray-700">{usd(inv.taxCents)}</dd>
        </div>
        <div className="flex justify-between border-t border-gray-200 pt-2 text-base font-bold text-gray-900">
          <dt>Total</dt>
          <dd className="tabular-nums">{usd(inv.totalCents)}</dd>
        </div>
        {inv.paidCents > 0 && inv.status !== "void" && (
          <div className="flex justify-between font-semibold text-gray-900">
            <dt>Amount due</dt>
            <dd className="tabular-nums">{usd(inv.balanceCents)}</dd>
          </div>
        )}
      </dl>

      {inv.payments.length > 0 && (
        <section aria-label="Payments" className="border-t border-gray-100 px-5 py-5 sm:px-6">
          <h2 className="mb-3 flex items-center gap-3 text-lg font-semibold text-gray-900">
            <span className="flex size-9 items-center justify-center rounded-lg bg-emerald-500 text-white">
              <IconCard />
            </span>
            Payments
          </h2>
          <ul className="space-y-2">
            {inv.payments.map((x) => (
              <li key={x.id} className="flex items-center justify-between gap-3 rounded-xl bg-gray-50 px-4 py-3 text-sm">
                <span className="flex items-center gap-3">
                  <span className="flex size-7 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                    <IconCard className="size-3.5" />
                  </span>
                  {dayOf(x.paidOn)} - {x.isDeposit ? "Deposit" : "Payment"}
                  {x.reference ? ` #${x.reference.replace(/^(Online |#)/, "")}` : ""} ({PAY_METHOD_LABEL[x.method]})
                  {x.refundedCents > 0 && <span className="text-gray-500">, {usd(x.refundedCents)} refunded</span>}
                </span>
                <span className="font-semibold tabular-nums">{usd(x.amountCents)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {inv.notes && (
        <section aria-label="Notes" className="border-t border-gray-100 px-5 py-4 text-sm whitespace-pre-line text-gray-700 sm:px-6">
          {inv.notes}
        </section>
      )}
      {inv.files.some((f) => f.shared) && (
        <section aria-label="Attachments" className="border-t border-gray-100 px-5 py-4 sm:px-6">
          <h2 className="font-semibold">Attachments</h2>
          <ul className="mt-2 flex flex-wrap gap-3">
            {inv.files
              .filter((f) => f.shared)
              .map((f) => (
                <li key={f.id}>
                  <a href={`${base}/files/${f.id}`} target="_blank" rel="noreferrer" className="block rounded-lg border border-gray-200 p-2 text-sm text-brand hover:bg-gray-50">
                    {f.contentType.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element -- private file, streamed by our own route
                      <img src={`${base}/files/${f.id}`} alt={f.name} className="h-28 w-40 rounded object-cover" />
                    ) : (
                      <span className="block px-2 py-6">{f.name}</span>
                    )}
                  </a>
                </li>
              ))}
          </ul>
        </section>
      )}
      {inv.company.payInstructions && inv.balanceCents > 0 && (
        <section aria-label="How to pay" className="border-t border-gray-100 px-5 py-4 text-sm sm:px-6">
          <h2 className="font-semibold">How to pay</h2>
          <p className="mt-1 break-words whitespace-pre-line text-gray-700">{inv.company.payInstructions}</p>
        </section>
      )}
    </article>
  );
}
