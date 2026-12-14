"use client";

import { useActionState } from "react";
import { ActionButton } from "@/components/ui/action-button";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { removeCompanyLogoAction, saveInvoiceSettingsAction, uploadCompanyLogoAction } from "../invoice-actions";

export function InvoiceSettings({ companyId, name, payInstructions, dueDays, address, logo }: { companyId: string; name: string; payInstructions: string; dueDays: number; address: string; logo: string | null }) {
  const { state, pending, onSubmit } = useKeepForm(saveInvoiceSettingsAction.bind(null, companyId));
  const [logoState, logoAction, logoPending] = useActionState(uploadCompanyLogoAction.bind(null, companyId), undefined);
  return (
    <section className="card p-4">
      <details>
        <summary className="cursor-pointer font-semibold">{name}: invoices and proposals</summary>
        <div className="mt-3 space-y-2">
          <span className="label">Logo on invoices and proposals</span>
          <div className="flex flex-wrap items-center gap-3">
            {logo ? (
              // eslint-disable-next-line @next/next/no-img-element -- the owner's uploaded logo
              <img src={logo} alt={`${name} logo`} className="h-16 w-auto border bg-white p-1" />
            ) : (
              <div className="flex h-16 w-28 items-center justify-center border border-dashed text-xs text-gray-500">No logo</div>
            )}
            <form action={logoAction} className="flex flex-wrap items-center gap-2">
              <input name="logo" type="file" accept="image/png,image/jpeg,image/webp" className="text-sm" aria-label={`${name} logo file`} />
              <button className="btn-secondary" disabled={logoPending}>
                {logoPending ? "Uploading…" : logo ? "Replace logo" : "Upload logo"}
              </button>
            </form>
            {logo && (
              <ActionButton className="btn-secondary" ask="Remove the logo from invoices and proposals?" action={removeCompanyLogoAction.bind(null, companyId)}>
                Remove
              </ActionButton>
            )}
          </div>
          <ErrorText text={logoState?.error} />
          {logoState?.ok && (
            <p role="status" className="text-sm text-emerald-700">
              {logoState.ok}
            </p>
          )}
        </div>
        <form onSubmit={onSubmit} className="mt-4 space-y-3">
          <label className="block">
            <span className="label">Company address, printed on invoices and proposals</span>
            <textarea name="address" rows={3} maxLength={300} className="input" defaultValue={address} placeholder={"Street\nSuite\nCity, State ZIP"} />
          </label>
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
