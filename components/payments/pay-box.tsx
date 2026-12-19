"use client";

import { useEffect, useState } from "react";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { formatCents, parseDollars } from "@/lib/money";
import { ONLINE_METHOD_LABEL, type OnlineMethod } from "@/lib/payment-options";

export type PayChoicesView = {
  balanceCents: number;
  methods: { method: OnlineMethod; feeCents: number; feeBps: number; feeMaxCents: number | null }[];
  alt: { label: string; text: string } | null;
};
type Result = { error?: string; ok?: string } | undefined;

const fee = (amountCents: number, m: PayChoicesView["methods"][number]) => {
  const f = Math.round((amountCents * m.feeBps) / 10_000);
  return m.feeMaxCents === null ? f : Math.min(f, m.feeMaxCents);
};

/** The customer's Pay box: card / bank through Stripe, or the alternative payment instructions. */
export function PayBox({ title, choices, action, fixedAmount = false, method: first, amountCents, bare }: { title: string; choices: PayChoicesView; action: (prev: Result, fd: FormData) => Promise<Result>; fixedAmount?: boolean; /** Start on this method. */ method?: OnlineMethod; /** Start with this amount (else the balance). */ amountCents?: number; /** Inside a dialog: no box of its own. */ bare?: boolean }) {
  const { state, pending, onSubmit } = useKeepForm(action);
  const [method, setMethod] = useState<OnlineMethod | null>(first ?? choices.methods[0]?.method ?? null);
  const [amount, setAmount] = useState(((amountCents ?? choices.balanceCents) / 100).toFixed(2));
  const [showAlt, setShowAlt] = useState(choices.methods.length === 0);
  // The action answers with Stripe's page; go there.
  useEffect(() => {
    if (state?.ok) window.location.assign(state.ok);
  }, [state]);
  const parsed = parseDollars(amount);
  // Say what's wrong while they type, before Stripe is ever asked.
  const problem = fixedAmount
    ? ""
    : parsed === null || parsed <= 0
      ? amount.trim()
        ? "Enter an amount above $0"
        : ""
      : parsed > choices.balanceCents
        ? `The most you can pay here is ${formatCents(choices.balanceCents, { cents: true })}`
        : "";
  const cents = problem ? 0 : (parsed ?? 0);
  const picked = choices.methods.find((m) => m.method === method);
  const extra = picked && cents > 0 ? fee(cents, picked) : 0;
  return (
    <section aria-label={title} className={bare ? "space-y-3" : "space-y-3 rounded-xl border bg-white p-4"}>
      {!bare && <h2 className="text-lg font-semibold">{title}</h2>}
      {choices.methods.length > 0 && (
        <form onSubmit={onSubmit} className="space-y-3">
          {!fixedAmount && (
            <label className="block">
              <span className="label">Amount to pay ($)</span>
              <input name="amount" className="input w-44" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} required aria-invalid={problem ? true : undefined} aria-describedby="pay-amount-help" />
              <span id="pay-amount-help" className={`mt-1 block text-xs ${problem ? "text-red-700" : "text-gray-500"}`}>
                {problem || `Up to ${formatCents(choices.balanceCents, { cents: true })}`}
              </span>
            </label>
          )}
          {fixedAmount && <input type="hidden" name="amount" value={amount} />}
          <fieldset className="space-y-2">
            <legend className="label">How would you like to pay?</legend>
            {choices.methods.map((m) => (
              <label key={m.method} className="flex items-center gap-2 text-sm">
                <input type="radio" name="method" value={m.method} checked={method === m.method} onChange={() => setMethod(m.method)} />
                {ONLINE_METHOD_LABEL[m.method]}
                {m.feeBps > 0 && <span className="text-gray-500">({(m.feeBps / 100).toFixed(2)}% convenience fee{m.feeMaxCents !== null ? `, up to ${formatCents(m.feeMaxCents, { cents: true })}` : ""})</span>}
              </label>
            ))}
          </fieldset>
          {cents > 0 && (
            <p className="text-sm" data-testid="pay-total">
              {extra > 0 ? `${formatCents(cents, { cents: true })} + ${formatCents(extra, { cents: true })} fee = ${formatCents(cents + extra, { cents: true })}` : `${formatCents(cents, { cents: true })}, no fee`}
            </p>
          )}
          <button className="btn-primary" disabled={pending || !method || cents <= 0}>
            {pending ? "Opening secure payment…" : `Pay ${cents > 0 ? formatCents(cents + extra, { cents: true }) : ""}`}
          </button>
          <ErrorText text={state?.error} />
          <p className="text-xs text-gray-500">You&apos;ll pay on Stripe&apos;s secure page. We never see your card or bank details.</p>
        </form>
      )}
      {choices.alt && (
        <div>
          {choices.methods.length > 0 && (
            <button type="button" className="btn-secondary" aria-expanded={showAlt} onClick={() => setShowAlt((v) => !v)}>
              {choices.alt.label}
            </button>
          )}
          {showAlt && <p className="mt-2 whitespace-pre-line text-sm">{choices.alt.text}</p>}
        </div>
      )}
    </section>
  );
}
