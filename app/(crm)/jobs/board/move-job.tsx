"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { JOB_COLUMNS, type JobColumn } from "@/lib/job-stages";
import { setJobColumnAction, setJobStatusAction } from "../../job-actions";

/** "Move to" on a pipeline card or the job page: moves the job to another stage (or cancels it). */
export function MoveJob({ jobId, title, column }: { jobId: string; title: string; column: JobColumn | null }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const options = JOB_COLUMNS.filter((c) => c.key !== "estimating" || column === "estimating");
  return (
    <div>
      <select
        aria-label={`Move ${title}`}
        value={column ?? "cancelled"}
        disabled={pending}
        onChange={(e) => {
          const next = e.target.value;
          setError(null);
          start(async () => {
            const r = next === "cancelled" ? await setJobStatusAction(jobId, "cancelled") : await setJobColumnAction(jobId, next);
            if (r && "error" in r && r.error) setError(r.error);
            else router.refresh();
          });
        }}
        className="border border-gray-300 bg-white py-1 pr-7 pl-3 text-xs text-gray-700 focus:border-brand focus:outline-none"
      >
        {options.map((c) => (
          <option key={c.key} value={c.key}>
            {c.key === column ? c.label : `Move to ${c.label}`}
          </option>
        ))}
        <option value="cancelled">{column === null ? "Cancelled" : "Cancel job"}</option>
      </select>
      {error && (
        <p role="alert" className="mt-1 text-xs text-red-700">
          {error}
        </p>
      )}
    </div>
  );
}
