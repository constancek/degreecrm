"use client";

// Helpers inside the line item dialog: the quantity calculator and "Write with AI".

import { useState, useTransition } from "react";
import { ErrorText } from "@/lib/client/use-keep-form";
import { CALCULATORS, MEASUREMENTS, calculatedQty, calculatorOf, type Calculator, type Measurements } from "@/lib/quote-math";

/** Area, volume or pitch: fills the quantity as the measurements are typed. They are kept with the line. */
export function QuantityCalculator({ initial, onQty }: { initial: Measurements; onQty: (qty: number) => void }) {
  const [kind, setKind] = useState<Calculator>(calculatorOf(initial));
  const [m, setM] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(initial).map(([k, v]) => [k, String(v)])));
  const work = (k: Calculator, values: Record<string, string>) => {
    const q = calculatedQty(k, Object.fromEntries(Object.entries(values).map(([f, v]) => [f, Number(v.replace(/,/g, "")) || 0])));
    if (q !== null) onQty(q);
  };
  return (
    <details className="rounded-md border border-gray-200 p-3" open={Object.keys(initial).length > 0}>
      <summary className="cursor-pointer text-sm font-medium">Calculator</summary>
      <div role="radiogroup" aria-label="Work out the quantity from" className="mt-2 flex flex-wrap gap-4 text-sm">
        {(Object.keys(CALCULATORS) as Calculator[]).map((k) => (
          <label key={k} className="flex items-center gap-2">
            <input
              type="radio"
              checked={kind === k}
              onChange={() => {
                setKind(k);
                work(k, m);
              }}
            />
            {CALCULATORS[k].label}
          </label>
        ))}
      </div>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        {CALCULATORS[kind].fields.map((f) => (
          <label key={f}>
            <span className="label">{MEASUREMENTS[f]}</span>
            <input
              name={`m.${f}`}
              className="input"
              inputMode="decimal"
              value={m[f] ?? ""}
              onChange={(e) => {
                const next = { ...m, [f]: e.target.value };
                setM(next);
                work(kind, next);
              }}
            />
          </label>
        ))}
      </div>
      <p className="mt-2 text-xs text-gray-500">Fills in the quantity. The measurements show under the line.</p>
    </details>
  );
}

export type WriteItem = (input: { name: string; notes: string }) => Promise<{ error: string } | { name: string; description: string }>;

/** Rough notes in, a suggested name and description out. Nothing changes until "Use this". */
export function AiWriter({ name, write, onUse }: { name: string; write: WriteItem; onUse: (v: { name: string; description: string }) => void }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [draft, setDraft] = useState<{ name: string; description: string } | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  if (!open)
    return (
      <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => setOpen(true)}>
        Write with AI
      </button>
    );
  return (
    <section aria-label="Write with AI" className="space-y-3 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm">
      {draft ? (
        <>
          <p className="font-semibold">{draft.name}</p>
          <p className="whitespace-pre-line text-gray-700">{draft.description}</p>
          <p className="text-xs text-gray-500">Check it before you use it. You can still edit it below.</p>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary"
              onClick={() => {
                onUse(draft);
                setDraft(null);
                setOpen(false);
              }}
            >
              Use this
            </button>
            <button type="button" className="btn-secondary" onClick={() => setDraft(null)}>
              Discard
            </button>
          </div>
        </>
      ) : (
        <>
          <label className="block">
            <span className="label">Describe the work in a few words</span>
            <textarea className="input" rows={3} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Tile shower walls to ceiling, customer supplies tile, waterproofing, grout and seal" />
          </label>
          <p className="text-xs text-gray-500">The more detail you give, the better. It won&apos;t add prices or promises.</p>
          <ErrorText text={error} />
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-primary"
              disabled={pending || !notes.trim()}
              onClick={() =>
                start(async () => {
                  setError("");
                  const r = await write({ name, notes });
                  if ("error" in r) setError(r.error);
                  else setDraft(r);
                })
              }
            >
              {pending ? "Writing…" : "Write it"}
            </button>
            <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </>
      )}
    </section>
  );
}
