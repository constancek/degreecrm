"use client";

import { useState, useTransition } from "react";

/** A button that runs a server action, asks first if told to, and shows the server's reason when it can't. */
export function ActionButton({ action, ask, label, className = "btn-secondary", children }: { action: () => Promise<{ error?: string } | undefined>; ask?: string; label?: string; className?: string; children: React.ReactNode }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex flex-col items-start gap-1">
      <button type="button" className={className} aria-label={label} disabled={pending} onClick={() => (!ask || confirm(ask)) && start(async () => setError((await action())?.error ?? ""))}>
        {children}
      </button>
      {error && (
        <span role="alert" className="text-sm text-red-700">
          {error}
        </span>
      )}
    </span>
  );
}
