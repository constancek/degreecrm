"use client";

import { useState, useTransition } from "react";

/** An on/off switch that saves right away through a server action. Shows the server's error under it if it fails. */
export function SwitchButton({ on, label, action, disabled }: { on: boolean; label: string; action: (on: boolean) => Promise<{ error?: string } | undefined>; disabled?: boolean }) {
  const [pending, start] = useTransition();
  const [value, setValue] = useState(on);
  const [error, setError] = useState<string>();
  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        role="switch"
        aria-checked={value}
        aria-label={label}
        disabled={disabled || pending}
        onClick={() =>
          start(async () => {
            const next = !value;
            setValue(next);
            setError(undefined);
            const r = await action(next);
            if (r?.error) {
              setValue(!next);
              setError(r.error);
            }
          })
        }
        className="flex items-center gap-2 text-sm text-gray-700 disabled:opacity-60"
      >
        <span className={`relative inline-block h-5 w-9 rounded-full ${value ? "bg-brand" : "bg-gray-300"}`}>
          <span className={`absolute top-0.5 size-4 rounded-full bg-white transition-all ${value ? "left-4.5" : "left-0.5"}`} />
        </span>
        <span>{label}</span>
      </button>
      {error && (
        <span role="alert" className="text-xs text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}
