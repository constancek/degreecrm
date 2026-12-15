"use client";

import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import type { FormResult } from "@/lib/server/form";

/** A settings card with one Save button that keeps what was typed when saving fails. */
export function SavingForm({ label, action, children }: { label: string; action: (prev: FormResult, fd: FormData) => Promise<FormResult>; children: React.ReactNode }) {
  const { state, pending, onSubmit } = useKeepForm<NonNullable<FormResult>>(action);
  return (
    <form onSubmit={onSubmit} aria-label={label} className="card space-y-5 p-4">
      <h2 className="font-semibold">{label}</h2>
      {children}
      <ErrorText text={state?.error} />
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        {state?.ok && !pending && (
          <p role="status" className="text-sm text-emerald-700">
            {state.ok}
          </p>
        )}
      </div>
    </form>
  );
}
