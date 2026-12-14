"use client";

import { useRef, useState, useTransition } from "react";
import { createJobAction, createPoAction, deleteJobAction, updateJobAction } from "../job-actions";
import { useDialog } from "@/lib/client/use-dialog";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { RemodelJobFields, type JobFieldValues } from "./remodel-fields";

export type JobTemplateOption = { id: string; name: string; jobTitle: string; jobNotes: string; materialsBudgetCents: number; itemCount: number; labelNames: string[] };

export function NewJobForm({ companyId, customerId, job, templates = [] }: { companyId: string; customerId?: string; job?: JobFieldValues; templates?: JobTemplateOption[] }) {
  const { state, pending, onSubmit } = useKeepForm(createJobAction.bind(null, companyId, customerId));
  const formRef = useRef<HTMLFormElement>(null);
  const [templateId, setTemplateId] = useState("");
  const picked = templates.find((t) => t.id === templateId);

  // Fills the job fields the template has, unless someone already typed something else there.
  function pick(id: string) {
    const prev = templates.find((t) => t.id === templateId);
    const next = templates.find((t) => t.id === id);
    const form = formRef.current;
    if (form) {
      const fill = (name: string, from: string, to: string) => {
        const el = form.elements.namedItem(name) as HTMLInputElement | HTMLTextAreaElement | null;
        if (el && (!el.value.trim() || el.value === from)) el.value = to;
      };
      const money = (c?: number) => (c ? (c / 100).toFixed(2) : "");
      fill("title", prev?.jobTitle ?? "", next?.jobTitle ?? "");
      fill("notes", prev?.jobNotes ?? "", next?.jobNotes ?? "");
      fill("materialsBudget", money(prev?.materialsBudgetCents), money(next?.materialsBudgetCents));
    }
    setTemplateId(id);
  }

  return (
    <form ref={formRef} onSubmit={onSubmit} className="card mt-4 space-y-4 p-4">
      {templates.length > 0 && (
        <div>
          <label className="label" htmlFor="job-template">
            Start from a template
          </label>
          <select id="job-template" name="templateId" className="input" value={templateId} onChange={(e) => pick(e.target.value)}>
            <option value="">None</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          {picked && (
            <p className="mt-1 text-sm text-gray-600">
              {[picked.itemCount ? `Adds ${picked.itemCount} checklist item${picked.itemCount === 1 ? "" : "s"}` : "", picked.labelNames.length ? `labels ${picked.labelNames.join(", ")}` : ""].filter(Boolean).join(" and ") || "Fills in the job details"}
              .
            </p>
          )}
        </div>
      )}
      <RemodelJobFields job={job} fixedCustomer={Boolean(customerId)} />
      <ErrorText text={state?.error} />
      <button className="btn-primary" disabled={pending}>
        {pending ? "Saving…" : "Create job"}
      </button>
    </form>
  );
}

export function EditJobButton({ jobId, number, job }: { jobId: string; number: string; job: JobFieldValues }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit job
      </button>
      {open && <EditJobDialog jobId={jobId} number={number} job={job} onClose={() => setOpen(false)} />}
    </>
  );
}

function EditJobDialog({ jobId, number, job, onClose }: { jobId: string; number: string; job: JobFieldValues; onClose: () => void }) {
  const ref = useDialog<HTMLDivElement>(onClose);
  const { state, pending, onSubmit } = useKeepForm(updateJobAction.bind(null, jobId), onClose);
  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 p-4">
      <div ref={ref} role="dialog" aria-modal="true" aria-label={`Edit ${number}`} tabIndex={-1} className="mx-auto my-6 w-full max-w-2xl rounded-lg bg-white p-4 shadow-xl">
        <h2 className="text-lg font-semibold">Edit {number}</h2>
        <form onSubmit={onSubmit} className="mt-3 space-y-4">
          <RemodelJobFields job={job} />
          <p className="text-xs text-gray-500">Customer name, phone and email change everywhere this customer appears.</p>
          <ErrorText text={state?.error} />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button className="btn-primary" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function DeleteJobButton({ jobId, name, poCount }: { jobId: string; name: string; poCount: number }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const pos = poCount ? ` and its ${poCount} purchase order${poCount === 1 ? "" : "s"}` : "";
  return (
    <div>
      <button
        type="button"
        className="text-sm text-gray-500 underline hover:text-red-700"
        disabled={pending}
        onClick={() => {
          if (!confirm(`Delete ${name}${pos}? This can't be undone.`)) return;
          start(async () => setError((await deleteJobAction(jobId))?.error ?? ""));
        }}
      >
        {pending ? "Deleting…" : "Delete job"}
      </button>
      <ErrorText text={error} />
    </div>
  );
}

export function NewPoButton({ jobId }: { jobId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className="btn-primary" disabled={pending} onClick={() => start(async () => setError((await createPoAction(jobId))?.error ?? ""))}>
        {pending ? "Creating…" : "New PO"}
      </button>
      <ErrorText text={error} />
    </span>
  );
}
