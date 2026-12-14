"use client";

import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { proposalSettingsAction } from "../quote-actions";

export function ProposalSettings({ companyId, name, terms, taxBps, depositBps, expiresDays }: { companyId: string; name: string; terms: string; taxBps: number; depositBps: number; expiresDays: number }) {
  const { state, pending, onSubmit } = useKeepForm(proposalSettingsAction.bind(null, companyId));
  return (
    <section className="card p-4">
      <h2 className="font-semibold">{name}: proposals</h2>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            <span className="label">Sales tax (%)</span>
            <input name="tax" inputMode="decimal" className="input" defaultValue={taxBps / 100} />
          </label>
          <label>
            <span className="label">Deposit (%)</span>
            <input name="deposit" inputMode="decimal" className="input" defaultValue={depositBps / 100} />
          </label>
          <label>
            <span className="label">Days until a proposal expires (0 = never)</span>
            <input name="expiresDays" inputMode="numeric" className="input" defaultValue={expiresDays} />
          </label>
        </div>
        <label className="block">
          <span className="label">Terms and conditions (shown on every proposal; the customer accepts them when approving)</span>
          <textarea name="terms" rows={14} maxLength={100_000} className="input font-mono text-xs" defaultValue={terms} placeholder={"1. Scope of Work. …\n2. Contract Price. …"} />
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
    </section>
  );
}
