"use client";

import { useState, useTransition } from "react";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { PAY_METHODS, PAY_METHOD_LABEL } from "@/lib/invoice-labels";
import { createInvoiceAction, deleteInvoiceAction, deleteInvoicePaymentAction, invoicePaymentAction, markSentAction, textInvoiceAction, voidInvoiceAction } from "../../invoice-actions";

function useAction() {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const run = (fn: () => Promise<{ error?: string } | undefined>, onOk?: () => void) =>
    start(async () => {
      const r = await fn();
      setError(r?.error ?? "");
      if (!r?.error) onOk?.();
    });
  return { pending, error, run };
}

export function NewInvoiceButton({ jobId }: { jobId: string }) {
  const { pending, error, run } = useAction();
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className="btn-primary" disabled={pending} onClick={() => run(() => createInvoiceAction(jobId))}>
        {pending ? "Creating…" : "New invoice"}
      </button>
      <ErrorText text={error} />
    </span>
  );
}

export function SendPanel({ id, sent, link, customer, canText, ready }: { id: string; sent: boolean; link: string; customer: string; canText: boolean; ready: boolean }) {
  const { pending, error, run } = useAction();
  const [note, setNote] = useState("");
  const unsaved = async () => (document.body.dataset.unsavedInvoice ? { error: "Save your changes first" } : undefined);
  const copy = () =>
    navigator.clipboard.writeText(link).then(
      () => setNote("Link copied"),
      () => setNote("Couldn't copy. Select the link above instead."),
    );
  return (
    <section className="card space-y-3 p-4 text-sm">
      <h2 className="font-semibold">{sent ? "Customer link" : `Send to ${customer}`}</h2>
      {!sent && !ready && <p className="text-gray-600">Add a line with a price and save first.</p>}
      {sent && <p className="rounded bg-gray-100 p-2 break-all">{link}</p>}
      <div className="flex flex-wrap gap-2">
        {canText && (
          <button
            type="button"
            className={sent ? "btn-secondary" : "btn-primary"}
            disabled={pending || !ready}
            onClick={() => {
              if (confirm(sent ? `Text ${customer} a reminder now?` : `Text this invoice to ${customer} now?`)) run(async () => (await unsaved()) ?? textInvoiceAction(id), () => setNote("Texted"));
            }}
          >
            {sent ? "Text a reminder" : "Text it"}
          </button>
        )}
        {sent ? (
          <button type="button" className="btn-secondary" onClick={copy}>
            Copy link
          </button>
        ) : (
          <button type="button" className="btn-secondary" disabled={pending || !ready} onClick={() => run(async () => (await unsaved()) ?? markSentAction(id))}>
            Get a link to send
          </button>
        )}
      </div>
      {note && (
        <p role="status" className="text-emerald-700">
          {note}
        </p>
      )}
      <ErrorText text={error} />
    </section>
  );
}

export function PaymentForm({ id, balanceCents, today, customerEmail }: { id: string; balanceCents: number; today: string; customerEmail: string | null }) {
  const { state, pending, onSubmit } = useKeepForm(invoicePaymentAction.bind(null, id));
  return (
    <form onSubmit={onSubmit} aria-label="Record a payment" className="mt-3 grid grid-cols-2 gap-3 border-t pt-3">
      <label>
        <span className="label">Amount ($)</span>
        <input name="amount" inputMode="decimal" className="input" required defaultValue={(balanceCents / 100).toFixed(2)} />
      </label>
      <label>
        <span className="label">Received</span>
        <input name="paidOn" type="date" className="input" required max={today} defaultValue={today} />
      </label>
      <label>
        <span className="label">How</span>
        <select name="method" className="input">
          {PAY_METHODS.map((m) => (
            <option key={m} value={m}>
              {PAY_METHOD_LABEL[m]}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="label">Check # or note</span>
        <input name="reference" className="input" maxLength={120} />
      </label>
      <label className="col-span-2 flex items-center gap-2 text-sm">
        <input type="checkbox" name="emailReceipt" defaultChecked={Boolean(customerEmail)} disabled={!customerEmail} />
        {customerEmail ? `Email a receipt to ${customerEmail}` : "Email a receipt (this customer has no email address)"}
      </label>
      <div className="col-span-2 space-y-2">
        <button className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Record payment"}
        </button>
        <ErrorText text={state?.error} />
      </div>
    </form>
  );
}

export function RemovePayment({ id, paymentId, amount }: { id: string; paymentId: string; amount: string }) {
  const { pending, error, run } = useAction();
  return (
    <span className="text-right">
      <button type="button" className="icon-btn" aria-label={`Remove the ${amount} payment`} disabled={pending} onClick={() => confirm(`Remove this ${amount} payment?`) && run(() => deleteInvoicePaymentAction(id, paymentId))}>
        ✕
      </button>
      <ErrorText text={error} />
    </span>
  );
}

export function RemoveInvoice({ id, number, draft }: { id: string; number: string; draft: boolean }) {
  const { pending, error, run } = useAction();
  return (
    <div className="mt-3">
      <button
        type="button"
        className="underline hover:text-red-700"
        disabled={pending}
        onClick={() => {
          if (confirm(draft ? `Delete draft ${number}?` : `Void ${number}? The customer's link will say it was cancelled. This can't be undone.`)) run(() => (draft ? deleteInvoiceAction(id) : voidInvoiceAction(id)));
        }}
      >
        {draft ? "Delete draft" : "Void invoice"}
      </button>
      <ErrorText text={error} />
    </div>
  );
}
