"use client";

import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { saveInvoiceSettingsAction } from "../invoice-actions";

export function InvoiceSettings({ companyId, name, payInstructions, dueDays }: { companyId: string; name: string; payInstructions: string; dueDays: number }) {
  const { state, pending, onSubmit } = useKeepForm(saveInvoiceSettingsAction.bind(null, companyId));
  return (
    <section className="card p-4">
      <details>
        <summary className="cursor-pointer font-semibold">{name}: invoices</summary>
        <form onSubmit={onSubmit} className="mt-3 space-y-3">
          <label className="block">
            <span className="label">How to pay, printed on every invoice</span>
            <textarea name="payInstructions" rows={3} maxLength={2000} className="input" defaultValue={payInstructions} placeholder="Who to make checks out to, where to mail them, Zelle details" />
          </label>
          <label className="block w-40">
            <span className="label">Days until due</span>
            <input name="invoiceDueDays" inputMode="numeric" className="input" defaultValue={dueDays} />
          </label>
          <ErrorText text={state?.error} />
          {state?.ok && (
            <p role="status" className="text-sm text-emerald-700">
              {state.ok}
            </p>
          )}
          <button className="btn-primary" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </button>
        </form>
      </details>
    </section>
  );
}
