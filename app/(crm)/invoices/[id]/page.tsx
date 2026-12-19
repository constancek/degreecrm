import { PayOptionsForm } from "@/components/payments/payment-settings";
import { FormDialog } from "@/components/ui/form-dialog";
import { refundPaymentAction } from "../../payment-actions";
import { paymentSettingsOf } from "@/lib/payment-options";
import { checkoutsFor, invoicePayOptions, stripeStatus } from "@/lib/services/online-payments";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { InvoicePaper } from "@/components/invoices/invoice-paper";
import { ActionButton } from "@/components/ui/action-button";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatYmd } from "@/lib/format";
import { INVOICE_STATE_LABEL, INVOICE_STATE_TONE, PAY_METHOD_LABEL } from "@/lib/invoice-labels";
import { formatCents, formatRate } from "@/lib/money";
import { NotFoundError } from "@/lib/services/actor";
import { easternYmd } from "@/lib/services/dispatch";
import { contractSummary, paymentSchedule, getInvoice, invoiceAddressChoices, invoiceProducts, invoiceSalespeople, listInvoices } from "@/lib/services/invoices";
import { addInvoiceFileAction, applyAdjustmentAction, deleteInvoiceFileAction, saveInvoiceDetailsAction, saveInvoiceNoteAction, shareInvoiceFileAction } from "../../invoice-actions";
import { DiscountFields, LateFeeFields, RemoveAdjustment } from "./invoice-adjust";
import { requireOffice } from "@/lib/session";
import { SendPanel as MessagePanel } from "@/components/messages/send-panel";
import { InvoiceEditor } from "./invoice-editor";
import { appSettingsOf } from "@/lib/services/app-settings";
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
  const [schedule, products, salespeople, addresses] = await Promise.all([paymentSchedule(user, id), editable ? invoiceProducts(user, inv.companyId) : [], invoiceSalespeople(user, inv.companyId), invoiceAddressChoices(user, id)]);
  const addr = (a: { street: string; unit: string | null; city: string; state: string; zip: string | null }) => [a.street + (a.unit ? ` ${a.unit}` : ""), a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const c = inv.job.customer;

  return (
    <div className="mx-auto w-full max-w-6xl p-4 pb-24">
      <Link href={`/jobs/${inv.jobId}`} className="text-sm text-brand hover:underline">
        ← {inv.job.title}
      </Link>
      <div className="mt-1 flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{inv.number}</h1>
        <Badge label={INVOICE_STATE_LABEL[inv.state]} tone={INVOICE_STATE_TONE[inv.state]} />
      </div>
      <p className="text-sm text-gray-600">{[c?.name, inv.job.number].filter(Boolean).join(", ")}</p>
      <div aria-label="More actions" role="group" className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        {inv.status !== "void" && (
          <>
            <FormDialog button="Apply late fee" title="Apply late fee" action={applyAdjustmentAction.bind(null, id, "late_fee")}>
              <LateFeeFields balanceCents={inv.balanceCents} />
            </FormDialog>
            {inv.balanceCents > 0 && (
              <FormDialog button="Apply discount" title="Apply discount" action={applyAdjustmentAction.bind(null, id, "discount")}>
                <DiscountFields balanceCents={inv.balanceCents} />
              </FormDialog>
            )}
          </>
        )}
        <a href={`/invoices/${id}/pdf?download=1`} className="btn-secondary">
          Download PDF
        </a>
        {inv.status !== "draft" && (
          <a href={inv.link} target="_blank" rel="noreferrer" className="btn-secondary">
            Customer view
          </a>
        )}
      </div>

      {inv.offlineRequested && (
        <p role="status" className="mt-3 border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          Offline requested: the customer said on {formatDateTime(inv.offlineRequestedAt!)} they&apos;ll pay another way{inv.offlineNote ? `: ${inv.offlineNote}` : "."} Record the payment when it arrives.
        </p>
      )}

      <div className="mt-4 grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          {editable ? (
            <InvoiceEditor
              key={inv.version}
              inv={{ id, version: inv.version, sent: inv.status === "sent", title: inv.title, issuedOn: inv.issuedOn, dueOn: inv.dueOn, taxCents: inv.taxCents, taxBps: inv.taxBps, notes: inv.notes, lateFeeCents: inv.lateFeeCents, discountCents: inv.discountCents, items: inv.items.map(({ id, description, details, qty, unitCents, taxable }) => ({ id, description, details, qty, unitCents, taxable })) }}
              contractCents={inv.job.totalCents}
              leftToBillCents={contract.toBillCents}
              products={products}
              schedule={schedule?.rows.map((r) => ({ label: r.label, cents: r.cents, line: r.line, on: r.invoice?.number ?? null })) ?? []}
            />
          ) : (
            <InvoicePaper inv={inv} />
          )}
        </div>
        <aside className="space-y-4">
          <section aria-label="Invoice details" className="card p-4 text-sm">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-semibold">Details</h2>
              {inv.status !== "void" && (
                <FormDialog button="Edit" title="Invoice details" className="text-sm text-brand hover:underline" action={saveInvoiceDetailsAction.bind(null, id)}>
                  <label className="block">
                    <span className="label">Invoice number</span>
                    <input name="number" className="input" required maxLength={40} defaultValue={inv.number} />
                  </label>
                  <label className="block">
                    <span className="label">Salesperson</span>
                    <select name="salespersonId" className="input" defaultValue={inv.salespersonId ?? ""}>
                      <option value="">Nobody</option>
                      {salespeople.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className="label">Address</span>
                    <select name="propertyId" className="input" defaultValue={inv.propertyId ?? inv.job.propertyId ?? ""}>
                      {!inv.job.propertyId && <option value="">No address</option>}
                      {addresses.map((a) => (
                        <option key={a.id} value={a.id}>
                          {addr(a)}
                          {a.id === inv.job.propertyId ? " (job address)" : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-start gap-2 text-sm">
                    <input type="checkbox" name="quantityOnly" className="mt-1" defaultChecked={inv.quantityOnly} />
                    <span>
                      Line item quantity only
                      <span className="block text-xs text-gray-500">The customer sees each line and its quantity, not its price. The totals still show.</span>
                    </span>
                  </label>
                </FormDialog>
              )}
            </div>
            <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
              <dt className="text-gray-600">Number</dt>
              <dd>{inv.number}</dd>
              <dt className="text-gray-600">Salesperson</dt>
              <dd>{inv.salesperson?.name ?? "Nobody"}</dd>
              <dt className="text-gray-600">Address</dt>
              <dd>{inv.site ? addr(inv.site) : "None"}</dd>
              <dt className="text-gray-600">Line prices</dt>
              <dd>{inv.quantityOnly ? "Hidden from the customer" : "Shown"}</dd>
            </dl>
          </section>
          <section aria-label="Attachments" className="card p-4 text-sm">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-semibold">Attachments</h2>
              {inv.status !== "void" && (
                <FormDialog button="Add file" title="Add a photo or PDF" className="text-sm text-brand hover:underline" action={addInvoiceFileAction.bind(null, id)}>
                  <input type="file" name="file" aria-label="File" accept="image/*,application/pdf" className="block text-sm" required />
                  <p className="text-xs text-gray-500">Up to 4 MB. The customer sees it on their invoice until you hide it.</p>
                </FormDialog>
              )}
            </div>
            {inv.files.length === 0 ? (
              <p className="mt-2 text-gray-600">None yet.</p>
            ) : (
              <ul className="mt-2 divide-y">
                {inv.files.map((f) => (
                  <li key={f.id} className="space-y-1 py-2">
                    <a href={`/invoices/${id}/files/${f.id}`} target="_blank" rel="noreferrer" className="break-words text-brand hover:underline">
                      {f.name}
                    </a>
                    <span className="block text-xs text-gray-500">{f.shared ? "Customer sees it" : "Office only"}</span>
                    <span className="flex gap-2">
                      <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`${f.shared ? "Hide" : "Show"} ${f.name}`} action={shareInvoiceFileAction.bind(null, id, f.id, !f.shared)}>
                        {f.shared ? "Hide from customer" : "Show to customer"}
                      </ActionButton>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" label={`Delete ${f.name}`} ask={`Delete ${f.name}?`} action={deleteInvoiceFileAction.bind(null, id, f.id)}>
                        Delete
                      </ActionButton>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-label="Company note" className="card p-4 text-sm">
            <div className="flex items-start justify-between gap-2">
              <h2 className="font-semibold">Company note</h2>
              <FormDialog button="Edit" title="Company note" className="text-sm text-brand hover:underline" action={saveInvoiceNoteAction.bind(null, id)}>
                <label className="block">
                  <span className="label">Only the office sees this</span>
                  <textarea name="companyNote" rows={6} className="input" maxLength={10_000} defaultValue={inv.companyNote} />
                </label>
              </FormDialog>
            </div>
            <p className="mt-2 whitespace-pre-line text-gray-700">{inv.companyNote || "Inside only. The note for the customer is in the invoice."}</p>
          </section>
          {inv.adjustments.length > 0 && (
            <section aria-label="Late fees and discounts" className="card p-4 text-sm">
              <h2 className="font-semibold">Late fees and discounts</h2>
              <ul className="mt-2 divide-y">
                {inv.adjustments.map((a) => (
                  <li key={a.id} className="flex items-start justify-between gap-2 py-2">
                    <span>
                      {a.name}
                      {a.percentBps != null && ` (${formatRate(a.percentBps)})`}: <span className="tabular-nums font-medium">{a.kind === "discount" ? "-" : "+"}{formatCents(a.amountCents, { cents: true })}</span>
                      {a.note && <span className="block text-gray-600">{a.note}</span>}
                      <span className="block text-gray-500">{[formatDateTime(a.createdAt), a.addedByName && `by ${a.addedByName}`].filter(Boolean).join(" ")}</span>
                    </span>
                    {inv.status !== "void" && <RemoveAdjustment id={id} adjustmentId={a.id} label={`${a.name} of ${formatCents(a.amountCents, { cents: true })}`} />}
                  </li>
                ))}
              </ul>
            </section>
          )}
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
              {pay.stripe.connected && (!settings.cardOn || !settings.achOn) && (
                <p role="note" className="mb-2 rounded-md bg-amber-50 p-2 text-amber-950">
                  {!settings.cardOn && !settings.achOn ? "Card and bank (ACH) payments are" : !settings.cardOn ? "Card payments are" : "Bank (ACH) payments are"} off for the whole company, so
                  ticking {!settings.cardOn && !settings.achOn ? "them" : "it"} here does nothing until they&apos;re turned on in{" "}
                  <Link href="/settings?section=payments" className="underline">
                    Settings → Payments
                  </Link>
                  .
                </p>
              )}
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
                          {p.isDeposit ? " (deposit)" : ""}
                          {p.feeCents > 0 ? <span className="text-gray-500"> (+ {formatCents(p.feeCents, { cents: true })} fee paid by the customer)</span> : null}
                          {p.refundedCents > 0 ? <span className="block font-medium text-rose-800">Refunded {formatCents(p.refundedCents, { cents: true })}</span> : null}
                          <span className="block text-gray-500">{[formatYmd(p.paidOn), p.reference, p.addedByName && `added by ${p.addedByName}`].filter(Boolean).join(", ")}</span>
                          {p.note && <span className="block text-gray-600">{p.note}</span>}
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
              {inv.balanceCents > 0 && <PaymentForm methods={(await appSettingsOf(inv.companyId)).payMethods} key={inv.balanceCents} id={id} balanceCents={inv.balanceCents} today={easternYmd(new Date())} customerEmail={inv.job.customer?.email ?? null} customerPhone={inv.job.customer?.phone ?? null} />}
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
