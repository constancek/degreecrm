"use client";

import { useActionState } from "react";
import { OPT_OUTS, type OptOutKey } from "@/lib/auto-messages";
import { saveOptOutsAction } from "./actions";

export function PreferencesForm({ token, values }: { token: string; values: Record<OptOutKey, boolean> }) {
  const [state, action, pending] = useActionState(saveOptOutsAction.bind(null, token), undefined);
  return (
    <form action={action} className="mt-6 space-y-3">
      <p className="text-sm text-gray-700">Tick what you don&apos;t want to get from us:</p>
      {OPT_OUTS.map((o) => (
        <label key={o.key} className="flex items-center gap-3 text-sm">
          <input type="checkbox" name={o.key} defaultChecked={values[o.key]} className="size-4" />
          {o.customer}
        </label>
      ))}
      <label className="flex items-center gap-3 border-t border-gray-200 pt-3 text-sm font-medium">
        <input type="checkbox" name="all" className="size-4" />
        Unsubscribe from everything
      </label>
      <button type="submit" disabled={pending} className="btn-primary">
        Save my choices
      </button>
      {state?.ok && (
        <p role="status" className="text-sm text-emerald-800">
          {state.ok}
        </p>
      )}
      {state?.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
