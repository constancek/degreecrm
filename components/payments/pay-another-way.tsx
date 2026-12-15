"use client";

import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";

type Result = { error?: string; ok?: string } | undefined;

/** The customer tells the office they'll pay by check, cash or another way. */
export function PayAnotherWay({ label, action }: { label: string; action: (prev: Result, fd: FormData) => Promise<Result> }) {
  const { state, pending, onSubmit } = useKeepForm(action);
  return (
    <section aria-label="Paying another way" className="rounded-md border bg-white p-4 text-sm">
      <form onSubmit={onSubmit} className="space-y-3">
        <p>Paying by check, cash or another way? Let us know so we can watch for it.</p>
        <label className="block">
          <span className="label">Note (optional)</span>
          <input name="note" className="input" maxLength={500} placeholder="e.g. Check in the mail Friday" />
        </label>
        <button className="btn-secondary" disabled={pending}>
          {pending ? "Sending…" : label}
        </button>
        <ErrorText text={state?.error} />
      </form>
    </section>
  );
}
