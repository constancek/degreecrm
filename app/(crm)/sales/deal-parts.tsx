"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { DEAL_STAGE_LABEL, OPEN_DEAL_STAGES } from "@/lib/deal-stages";
import type { DealStage } from "@/generated/prisma/enums";
import { moveDealAction } from "../deal-actions";

/** "Move" on a deal: changes its column. Won asks first, then opens the job it became. */
export function MoveDeal({ dealId, title, stage }: { dealId: string; title: string; stage: DealStage }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <select
        aria-label={`Move ${title}`}
        value={stage}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as DealStage;
          if (next === "won" && !confirm(`Mark "${title}" as won? It becomes a scheduled job.`)) {
            e.target.value = stage;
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
        {[...OPEN_DEAL_STAGES, "won" as const].map((s) => (
          <option key={s} value={s}>
            {s === stage ? DEAL_STAGE_LABEL[s] : s === "won" ? "Won: make it a job" : `Move to ${DEAL_STAGE_LABEL[s]}`}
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
