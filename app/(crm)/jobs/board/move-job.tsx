"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { JOB_STATUS_LABEL, REMODEL_STATUSES, type RemodelStatus } from "@/lib/job-labels";
import { setJobStatusAction } from "../../job-actions";

/** "Move to" on a pipeline card: changes the job's status, which moves it to that column. */
export function MoveJob({ jobId, title, status }: { jobId: string; title: string; status: RemodelStatus }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <select
        aria-label={`Move ${title}`}
        value={status}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value as RemodelStatus;
          setError(null);
          start(async () => {
            const r = await setJobStatusAction(jobId, next);
            if (r && "error" in r && r.error) setError(r.error);
            else router.refresh();
          });
        }}
        className="rounded-full border border-gray-300 bg-white py-1 pr-7 pl-3 text-xs text-gray-700 focus:border-brand focus:outline-none"
      >
        {REMODEL_STATUSES.map((s) => (
          <option key={s} value={s}>
            {s === status ? JOB_STATUS_LABEL[s] : `Move to ${JOB_STATUS_LABEL[s]}`}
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
