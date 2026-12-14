"use client";

import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import type { PayOptions, PaymentSettings } from "@/lib/payment-options";
import { payOptionsAction, paymentSettingsAction } from "@/app/(crm)/payment-actions";

const Ok = ({ text }: { text?: string }) =>
  text ? (
    <p role="status" className="text-sm text-emerald-700">
      {text}
    </p>
  ) : null;

const pct = (bps: number) => (bps ? (bps / 100).toFixed(2) : "");

function Switch({ name, label, on }: { name: string; label: string; on: boolean }) {
  return (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name={name} defaultChecked={on} /> {label}
    </label>
  );
}

function OptionSwitches({ prefix, value, deposit }: { prefix: string; value: PayOptions; deposit?: boolean }) {
  return (
    <div className="space-y-2">
      {deposit && <input type="hidden" name={`${prefix}financingShown`} value="1" />}
      {deposit && <Switch name={`${prefix}financing`} label="Show the financing widget" on={value.financing} />}
      <Switch name={`${prefix}card`} label={deposit ? "Accept deposit by card" : "Allow card payment"} on={value.card} />
      <Switch name={`${prefix}waiveCardFee`} label="Waive the card fee" on={value.waiveCardFee} />
      <Switch name={`${prefix}ach`} label={deposit ? "Accept deposit by bank (ACH)" : "Allow bank (ACH) payment"} on={value.ach} />
      <Switch name={`${prefix}waiveAchFee`} label="Waive the ACH fee" on={value.waiveAchFee} />
      <Switch name={`${prefix}alt`} label="Allow the alternative payment" on={value.alt} />
    </div>
  );
}

type Stripe = { connected: boolean; mode: string | null; liveKeyBlocked: boolean };

/** Settings -> Payments (DripJobs "Configure Payment Options"): provider, fees, alternative payment, defaults. */
export function PaymentSettingsForm({ companyId, name, settings, stripe, payInstructions }: { companyId: string; name: string; settings: PaymentSettings; stripe: Stripe; payInstructions: string }) {
  const { state, pending, onSubmit } = useKeepForm(paymentSettingsAction.bind(null, companyId));
  return (
    <section aria-label={`${name} payments`} className="card space-y-4 p-4">
      <h2 className="font-semibold">{name}</h2>
      <div role="note" aria-label="Payment provider" className={`border p-3 text-sm ${stripe.connected ? (stripe.mode === "live" ? "border-emerald-300 bg-emerald-50" : "border-amber-300 bg-amber-50") : "border-gray-300 bg-gray-50"}`}>
        {stripe.connected ? (
          <p>
            <span className="font-semibold">Stripe: {stripe.mode === "live" ? "live" : stripe.mode === "mock" ? "test stand-in" : "test mode"}.</span>{" "}
            {stripe.mode === "live" ? "Customers' payments are real." : "Customers can try paying with Stripe's test cards; no real money moves."}
          </p>
        ) : stripe.liveKeyBlocked ? (
          <p>
            <span className="font-semibold">Stripe: off.</span> A live key is set, but live payments aren&apos;t switched on yet.
          </p>
        ) : (
          <p>
            <span className="font-semibold">Stripe: not connected.</span> Pay buttons stay hidden until Stripe keys are added to the app&apos;s settings (STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET).
          </p>
        )}
      </div>
      <form onSubmit={onSubmit} className="space-y-5">
        <div className="grid gap-4 md:grid-cols-2">
          <fieldset className="space-y-3 border p-3">
            <legend className="px-1 font-semibold">Card payments</legend>
            <Switch name="cardOn" label="Card payments on" on={settings.cardOn} />
            <label className="block">
              <span className="label">Card convenience fee (%)</span>
              <input name="cardFee" className="input w-32" inputMode="decimal" defaultValue={pct(settings.cardFeeBps)} placeholder="0" />
            </label>
          </fieldset>
          <fieldset className="space-y-3 border p-3">
            <legend className="px-1 font-semibold">Bank account (ACH) payments</legend>
            <Switch name="achOn" label="ACH payments on" on={settings.achOn} />
            <div className="flex flex-wrap gap-3">
              <label className="block">
                <span className="label">ACH convenience fee (%)</span>
                <input name="achFee" className="input w-32" inputMode="decimal" defaultValue={pct(settings.achFeeBps)} placeholder="0" />
              </label>
              <label className="block">
                <span className="label">Max ACH fee ($)</span>
                <input name="achFeeMax" className="input w-32" inputMode="decimal" defaultValue={settings.achFeeMaxCents === null ? "" : (settings.achFeeMaxCents / 100).toFixed(2)} placeholder="No cap" />
              </label>
            </div>
            <p className="text-xs text-gray-500">Bank payments take a few business days to clear; the payment is recorded once Stripe says it cleared.</p>
          </fieldset>
        </div>
        <fieldset className="space-y-3 border p-3">
          <legend className="px-1 font-semibold">Alternative payment</legend>
          <Switch name="altOn" label="Alternative payment on" on={settings.altOn} />
          <label className="block">
            <span className="label">Button name</span>
            <input name="altLabel" className="input w-60" maxLength={40} defaultValue={settings.altLabel} />
          </label>
          <label className="block">
            <span className="label">Alternative payment proposal instructions</span>
            <textarea name="altQuoteText" className="input" rows={3} maxLength={4000} defaultValue={settings.altQuoteText} placeholder="Shown with the deposit. Empty = the invoice instructions." />
          </label>
          <p className="text-sm text-gray-600">
            Alternative payment invoice instructions are the &quot;How to pay&quot; text in Settings -&gt; Invoices{payInstructions ? `: “${payInstructions.slice(0, 80)}${payInstructions.length > 80 ? "…" : ""}”` : " (empty)"}.
          </p>
        </fieldset>
        <fieldset className="space-y-3 border p-3">
          <legend className="px-1 font-semibold">Financing (Acorn Finance)</legend>
          <Switch name="financingOn" label="Add the financing widget to proposals" on={settings.financingOn} />
          <label className="block">
            <span className="label">Your Acorn link</span>
            <input name="acornLink" className="input" type="url" maxLength={500} defaultValue={settings.acornLink} placeholder="https://..." />
            <span className="mt-1 block text-xs text-gray-500">The application link from your Acorn Finance account. &quot;Check my rate&quot; opens it; the office is told who opened it.</span>
          </label>
          <div className="flex flex-wrap gap-3">
            <label className="block">
              <span className="label">Example rate for the estimate (APR %)</span>
              <input name="financingApr" className="input w-32" inputMode="decimal" defaultValue={settings.financingAprBps === null ? "" : (settings.financingAprBps / 100).toFixed(2)} placeholder="None" />
            </label>
            <label className="block">
              <span className="label">Example term (months)</span>
              <input name="financingMonths" className="input w-32" inputMode="numeric" defaultValue={settings.financingMonths ?? ""} placeholder="None" />
            </label>
          </div>
          <p className="text-xs text-gray-500">With both set, proposals show &quot;From $X/month&quot; worked out from them and say it&apos;s an estimate. Leave them empty to show only &quot;Check my rate&quot;.</p>
          <label className="block">
            <span className="label">Pay with financing instructions</span>
            <textarea name="financingText" className="input" rows={2} maxLength={4000} defaultValue={settings.financingText} />
          </label>
        </fieldset>
        <div className="grid gap-4 md:grid-cols-2">
          <fieldset className="space-y-2 border p-3">
            <legend className="px-1 font-semibold">Proposal deposit defaults</legend>
            <OptionSwitches prefix="deposit." value={settings.deposit} deposit />
          </fieldset>
          <fieldset className="space-y-2 border p-3">
            <legend className="px-1 font-semibold">Invoice defaults</legend>
            <OptionSwitches prefix="invoice." value={settings.invoice} />
          </fieldset>
        </div>
        <p className="text-xs text-gray-500">Defaults apply to proposals and invoices that don&apos;t have their own choice. Currency: US dollars.</p>
        <div className="flex items-center gap-3">
          <button className="btn-primary" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </button>
          <Ok text={state?.ok} />
        </div>
        <ErrorText text={state?.error} />
      </form>
    </section>
  );
}

/** One invoice's or proposal's online payment choices (the "Settings" of a record in DripJobs). */
export function PayOptionsForm({ what, path, value, own, deposit }: { what: { invoiceId?: string; quoteId?: string }; path: string; value: PayOptions; own: boolean; deposit?: boolean }) {
  const { state, pending, onSubmit } = useKeepForm(payOptionsAction.bind(null, what, path));
  return (
    <form onSubmit={onSubmit} aria-label={deposit ? "Deposit payment options" : "Online payment options"} className="space-y-2 text-sm">
      <OptionSwitches prefix="" value={value} deposit={deposit} />
      <Switch name="useDefaults" label="Use the Settings -> Payments defaults instead" on={!own} />
      <div className="flex items-center gap-3">
        <button className="btn-secondary" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        <Ok text={state?.ok} />
      </div>
      <ErrorText text={state?.error} />
    </form>
  );
}
