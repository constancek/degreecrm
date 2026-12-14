import { PayOptionsForm } from "@/components/payments/payment-settings";
import { FormDialog } from "@/components/ui/form-dialog";
import { refundPaymentAction } from "../../payment-actions";
import { paymentSettingsOf } from "@/lib/payment-options";
import { checkoutsFor, invoicePayOptions, stripeStatus } from "@/lib/services/online-payments";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { InvoicePaper } from "@/components/invoices/invoice-paper";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatYmd } from "@/lib/format";
import { INVOICE_STATE_LABEL, INVOICE_STATE_TONE, PAY_METHOD_LABEL } from "@/lib/invoice-labels";
import { formatCents } from "@/lib/money";
import { NotFoundError } from "@/lib/services/actor";
import { easternYmd } from "@/lib/services/dispatch";
import { contractSummary, getInvoice, listInvoices } from "@/lib/services/invoices";
import { requireOffice } from "@/lib/session";
import { SendPanel as MessagePanel } from "@/components/messages/send-panel";
import { InvoiceEditor } from "./invoice-editor";
import { PaymentForm, RemoveInvoice, RemovePayment, SendPanel } from "./invoice-parts";

const CHECKOUT_LABEL: Record<string, string> = { open: "Started, not finished", processing: "Bank payment clearing", recording: "Recording", paid: "Paid", failed: "Failed", expired: "Not finished" };

export const metadata: Metadata = { title: "Invoice" };

export default async function InvoicePage({ params }: PageProps<"/invoices/[id]">) {
  const user = await requireOffice();
  const { id } = await params;
  const inv = await getInvoice(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const settings = paymentSettingsOf(inv.company.payments);
  const pay = { stripe: stripeStatus(), options: await invoicePayOptions(inv, settings), checkouts: await checkoutsFor(user, id) };
  const jobInvoices = await listInvoices(user, { companyId: inv.companyId, jobId: inv.jobId, filter: "all" });
  const contract = contractSummary(inv.job.totalCents, jobInvoices.filter((i) => i.id !== id));
  const editable = inv.status !== "void" && inv.payments.length === 0;
  const c = inv.job.customer;

  return (
    <div className="mx-auto w-full max-w-6xl p-4 pb-24">
      <Link href={`/jobs/${inv.jobId}`} className="text-sm text-brand hover:underline">
        ← {inv.job.title}
      </Link>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{inv.number}</h1>
        <Badge label={INVOICE_STATE_LABEL[inv.state]} tone={INVOICE_STATE_TONE[inv.state]} />
        <a href={`/invoices/${id}/pdf`} target="_blank" className="text-sm text-brand hover:underline">
          PDF
        </a>
      </div>
      <p className="text-sm text-gray-600">{[c?.name, inv.job.number].filter(Boolean).join(", ")}</p>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          {editable ? (
            <InvoiceEditor
              key={inv.version}
              inv={{ id, version: inv.version, sent: inv.status === "sent", title: inv.title, issuedOn: inv.issuedOn, dueOn: inv.dueOn, taxCents: inv.taxCents, notes: inv.notes, items: inv.items.map(({ id, description, details, qty, unitCents }) => ({ id, description, details, qty, unitCents })) }}
              contractCents={inv.job.totalCents}
              leftToBillCents={contract.toBillCents}
            />
          ) : (
            <InvoicePaper inv={inv} />
          )}
        </div>
        <aside className="space-y-4">
          {inv.status !== "void" && inv.state !== "paid" && (
            <SendPanel id={id} sent={inv.status === "sent"} link={inv.link} customer={c?.name ?? "the customer"} canText={false} ready={inv.totalCents > 0} />
          )}
          {inv.status !== "void" && inv.totalCents > 0 && (
            <section aria-label="Email or text" className="card p-4 text-sm">
              <MessagePanel actor={user} kind="invoice" id={id} noun="invoice" path={`/invoices/${id}`} canSend={inv.state !== "paid"} />
            </section>
          )}
          {inv.status !== "void" && inv.balanceCents > 0 && (
            <section aria-label="Online payment" className="card p-4 text-sm">
              <h2 className="mb-2 font-semibold">Online payment</h2>
              <p className="mb-2 text-gray-600">
                {pay.stripe.connected ? `What the customer can use on their invoice link (Stripe ${pay.stripe.mode === "live" ? "live" : "test mode"}).` : "Stripe isn't connected yet, so the customer sees only the alternative payment instructions."}
              </p>
              <PayOptionsForm what={{ invoiceId: id }} path={`/invoices/${id}`} value={pay.options} own={Boolean(inv.payOptions)} />
              {pay.checkouts.length > 0 && (
                <ul aria-label="Online payment attempts" className="mt-3 divide-y border">
                  {pay.checkouts.map((c) => (
                    <li key={c.id} className="flex justify-between gap-2 px-3 py-2">
                      <span>
                        {formatCents(c.amountCents, { cents: true })} by {c.method === "card" ? "card" : "bank"}
                        {c.feeCents > 0 ? ` + ${formatCents(c.feeCents, { cents: true })} fee` : ""}
                      </span>
                      <span className="text-gray-600">{CHECKOUT_LABEL[c.status] ?? c.status}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
          {inv.status !== "void" && inv.totalCents > 0 && (inv.balanceCents > 0 || inv.status === "sent") && (
            <section aria-label="Payment request" className="card p-4 text-sm">
              <h2 className="mb-2 font-semibold">Payment requests</h2>
              <p className="mb-2 text-gray-600">Ask for part of what&apos;s owed (a progress payment). The link opens this invoice.</p>
              <MessagePanel actor={user} kind="payment_request" id={id} noun="payment request" path={`/invoices/${id}`} canSend={inv.balanceCents > 0} />
            </section>
          )}
          {inv.status === "sent" && (
            <section className="card p-4 text-sm">
              <h2 className="font-semibold">Payments</h2>
              {inv.payments.length > 0 && (
                <ul className="mt-2 divide-y">
                  {inv.payments.map((p) => (
                    <li key={p.id} aria-label={`Payment of ${formatCents(p.amountCents, { cents: true })}`} className="space-y-2 py-2">
                      <div className="flex items-start justify-between gap-2">
                        <span>
                          <span className="font-medium tabular-nums">{formatCents(p.amountCents, { cents: true })}</span> {PAY_METHOD_LABEL[p.method]}
                          {p.checkoutId ? " online" : ""}
                          {p.feeCents > 0 ? <span className="text-gray-500"> (+ {formatCents(p.feeCents, { cents: true })} fee paid by the customer)</span> : null}
                          {p.refundedCents > 0 ? <span className="block font-medium text-rose-800">Refunded {formatCents(p.refundedCents, { cents: true })}</span> : null}
                          <span className="block text-gray-500">{[formatYmd(p.paidOn), p.reference, p.addedByName && `added by ${p.addedByName}`].filter(Boolean).join(", ")}</span>
                        </span>
                        {user.role === "owner" && !p.checkoutId && <RemovePayment id={id} paymentId={p.id} amount={formatCents(p.amountCents)} />}
                        {user.role === "owner" && p.checkoutId && p.amountCents > p.refundedCents && (
                          <FormDialog button="Refund" title={`Refund the ${formatCents(p.amountCents, { cents: true })} online payment`} submit="Refund" action={refundPaymentAction.bind(null, p.id, `/invoices/${id}`)}>
                            <p className="text-sm text-gray-600">Stripe sends the money back to the customer&apos;s card or bank. The convenience fee isn&apos;t refunded. The refunded amount is owed on the invoice again.</p>
                            <label className="block">
                              <span className="label">Amount to refund ($)</span>
                              <input name="amount" className="input w-40" inputMode="decimal" required defaultValue={((p.amountCents - p.refundedCents) / 100).toFixed(2)} />
                            </label>
                          </FormDialog>
                        )}
                      </div>
                      <MessagePanel actor={user} kind="receipt" id={p.id} noun="receipt" path={`/invoices/${id}`} />
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2">
                {inv.balanceCents > 0 ? (
                  <>
                    <span className="font-semibold">{formatCents(inv.balanceCents, { cents: true })}</span> owed
                  </>
                ) : (
                  "Paid in full"
                )}
              </p>
              {inv.balanceCents > 0 && <PaymentForm key={inv.balanceCents} id={id} balanceCents={inv.balanceCents} today={easternYmd(new Date())} customerEmail={inv.job.customer?.email ?? null} />}
            </section>
          )}
          <section className="card p-4 text-sm text-gray-600">
            <ul className="space-y-1">
              <li>Started {formatDateTime(inv.createdAt)}{inv.createdByName && ` by ${inv.createdByName}`}</li>
              {inv.sentAt && <li>Sent {formatDateTime(inv.sentAt)}</li>}
              {inv.viewedAt && <li>Link first opened {formatDateTime(inv.viewedAt)}</li>}
              {inv.remindedAt && <li>Last reminder {formatDateTime(inv.remindedAt)}</li>}
              {inv.voidedAt && <li>Voided {formatDateTime(inv.voidedAt)}</li>}
            </ul>
            {inv.status !== "void" && inv.payments.length === 0 && <RemoveInvoice id={id} number={inv.number} draft={inv.status === "draft"} />}
          </section>
        </aside>
      </div>
    </div>
  );
}
