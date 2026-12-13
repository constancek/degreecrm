"use client";

import { useState, useTransition } from "react";
import { useDialog } from "@/lib/client/use-dialog";
import { createPoAction } from "../job-actions";

type JobOption = { id: string; label: string; detail: string };

/** New PO → search for the job it's for. */
export function NewPoPicker({ jobs }: { jobs: JobOption[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
        New PO
      </button>
      {open && <Picker jobs={jobs} onClose={() => setOpen(false)} />}
    </>
  );
}

function Picker({ jobs, onClose }: { jobs: JobOption[]; onClose: () => void }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const shown = jobs.filter((j) => `${j.label} ${j.detail}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4" onClick={onClose}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label="New purchase order" tabIndex={-1} onClick={(e) => e.stopPropagation()} className="mx-auto mt-16 w-full max-w-md rounded-lg bg-white p-4 shadow-xl">
        <h2 className="font-semibold">Which job is this PO for?</h2>
        <input className="input mt-2" type="search" placeholder="Search jobs" aria-label="Search jobs" value={q} onChange={(e) => setQ(e.target.value)} />
        {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
        <ul className="mt-2 max-h-80 divide-y overflow-y-auto">
          {shown.map((j) => (
            <li key={j.id}>
              <button type="button" disabled={pending} onClick={() => start(async () => setError((await createPoAction(j.id))?.error ?? ""))} className="flex min-h-11 w-full items-center justify-between gap-3 px-2 text-left text-sm hover:bg-gray-50 disabled:opacity-50">
                <span className="font-medium">{j.label}</span>
                <span className="shrink-0 text-xs text-gray-500">{j.detail}</span>
              </button>
            </li>
          ))}
        </ul>
        {shown.length === 0 && <p className="py-4 text-sm text-gray-600">{jobs.length ? "No open jobs match." : "There are no open jobs yet. Add a job first."}</p>}
        <div className="mt-3 text-right">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
