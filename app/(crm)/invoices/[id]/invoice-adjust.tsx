"use client";

import { useState, useTransition } from "react";
import { ErrorText } from "@/lib/client/use-keep-form";
import { formatCents } from "@/lib/money";
import { removeAdjustmentAction } from "../../invoice-actions";

const NOTE_HINT = "You can add an optional note here...";

/** Apply Late Fee: a fixed amount or a percent of what's still owed. */
export function LateFeeFields({ balanceCents }: { balanceCents: number }) {
  const [type, setType] = useState<"fixed" | "percent">("fixed");
  return (
    <>
      <p className="text-sm text-gray-600">Still owed: {formatCents(balanceCents, { cents: true })}. The fee is added to the invoice total and shows on the customer&apos;s link and PDF.</p>
      <label className="block">
        <span className="label">Type</span>
        <select name="type" className="input" value={type} onChange={(e) => setType(e.target.value as "fixed" | "percent")}>
          <option value="fixed">Fixed amount</option>
          <option value="percent">Percentage of what&apos;s owed</option>
        </select>
      </label>
      {type === "fixed" ? (
        <label className="block">
          <span className="label">Late fee ($)</span>
          <input name="amount" className="input w-40" inputMode="decimal" placeholder="0.00" required />
        </label>
      ) : (
        <label className="block">
          <span className="label">Late fee (%)</span>
          <input name="percent" className="input w-40" inputMode="decimal" placeholder="1.5" required />
        </label>
      )}
      <NameNote name="Late fee" />
    </>
  );
}

/** Apply Discount: quick 5/10/15/20%, or a percent and an amount that follow each other. */
export function DiscountFields({ balanceCents }: { balanceCents: number }) {
  const [percent, setPercent] = useState("");
  const [amount, setAmount] = useState("");
  const [type, setType] = useState<"fixed" | "percent">("fixed");
  const fromPercent = (p: string) => {
    setPercent(p);
    setType("percent");
    const n = Number(p);
    setAmount(p.trim() && n > 0 && n <= 100 ? (Math.round((balanceCents * n) / 100) / 100).toFixed(2) : "");
  };
  const fromAmount = (a: string) => {
    setAmount(a);
    setType("fixed");
    const c = Math.round(Number(a.replace(/[$,]/g, "")) * 100);
    setPercent(a.trim() && c > 0 && balanceCents > 0 ? String(Math.round((c / balanceCents) * 10_000) / 100) : "");
  };
  return (
    <>
      <h3 className="font-semibold">Remaining balance: {formatCents(balanceCents, { cents: true })}</h3>
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-gray-600">Quick discount</span>
        {[5, 10, 15, 20].map((p) => (
          <button key={p} type="button" className="btn-secondary" aria-pressed={type === "percent" && percent === String(p)} onClick={() => fromPercent(String(p))}>
            {p}%
          </button>
        ))}
      </div>
      <input type="hidden" name="type" value={type} />
      <div className="flex flex-wrap gap-3">
        <label>
          <span className="label">Discount (%)</span>
          <input name="percent" className="input w-28" inputMode="decimal" value={percent} onChange={(e) => fromPercent(e.target.value)} />
        </label>
        <label>
          <span className="label">Amount ($)</span>
          <input name="amount" className="input w-36" inputMode="decimal" placeholder="0.00" value={amount} onChange={(e) => fromAmount(e.target.value)} />
        </label>
      </div>
      <NameNote name="Discount" />
    </>
  );
}

function NameNote({ name }: { name: string }) {
  return (
    <>
      <label className="block">
        <span className="label">Name</span>
        <input name="name" className="input" maxLength={120} defaultValue={name} />
      </label>
      <label className="block">
        <span className="label">Note</span>
        <textarea name="note" className="input" rows={2} maxLength={1000} placeholder={NOTE_HINT} />
      </label>
    </>
  );
}

export function RemoveAdjustment({ id, adjustmentId, label }: { id: string; adjustmentId: string; label: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      <button
        type="button"
        className="text-sm text-red-700 hover:underline"
        disabled={pending}
        aria-label={`Remove ${label}`}
        onClick={() => {
          if (confirm(`Remove ${label}?`)) start(async () => setError((await removeAdjustmentAction(id, adjustmentId)).error ?? ""));
        }}
      >
        Remove
      </button>
      <ErrorText text={error} />
    </span>
  );
}
