"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { moveDealAction } from "../deal-actions";

/** "Move" on a deal: changes its column (built-in stages and the owner's own columns, `c:<id>`). Won asks first, then
 * opens the job it became. */
export function MoveDeal({ dealId, title, column, choices }: { dealId: string; title: string; column: string; choices: { key: string; label: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <select
        aria-label={`Move ${title}`}
        value={column}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          if (next === "won" && !confirm(`Mark "${title}" as won? It becomes a scheduled job.`)) {
            e.target.value = column;
            return;
          }
          setError(null);
          start(async () => {
            const r = await moveDealAction(dealId, next);
            if (r?.error) setError(r.error);
            else if (r?.jobId) router.push(`/jobs/${r.jobId}`);
            else router.refresh();
          });
        }}
        className="max-w-40 rounded-full border border-gray-300 bg-white py-1 pr-7 pl-3 text-xs text-gray-700 focus:border-brand focus:outline-none"
      >
        {[...choices, { key: "won", label: "Won" }].map((c) => (
          <option key={c.key} value={c.key}>
            {c.key === column ? c.label : c.key === "won" ? "Won: make it a job" : `Move to ${c.label}`}
          </option>
        ))}
      </select>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
