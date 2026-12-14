"use client";

import { useState, useTransition } from "react";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { deleteChecklistAction, saveChecklistAction } from "../../work-actions";

export type TemplateValues = { id: string; name: string; text: string; jobTitle: string; jobNotes: string; materialsBudgetCents: number; labelIds: string[] };

export function ChecklistForm({ companyId, template, labels }: { companyId: string; template?: TemplateValues; labels: { id: string; name: string }[] }) {
  const { state, pending, onSubmit } = useKeepForm(saveChecklistAction.bind(null, companyId, template?.id));
  const [deleting, start] = useTransition();
  const [error, setError] = useState("");
  const hasJob = Boolean(template && (template.jobTitle || template.jobNotes || template.materialsBudgetCents || template.labelIds.length));
  return (
    <form onSubmit={onSubmit} className="card space-y-3 p-4" aria-label={template?.name ?? "New checklist"}>
      <label className="block">
        <span className="label">{template ? "Name" : "New checklist name"}</span>
        <input name="name" className="input" defaultValue={template?.name} />
      </label>
      <label className="block">
        <span className="label">Items, one per line</span>
        <textarea name="items" className="input" rows={template ? Math.min(12, template.text.split("\n").length + 1) : 6} defaultValue={template?.text} />
      </label>
      <details open={hasJob} className="border-t pt-3">
        <summary className="cursor-pointer text-sm font-medium">For new jobs (optional)</summary>
        <p className="mt-1 text-sm text-gray-600">Pick this on New job to fill these in and add the items and labels to the job.</p>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Job name</span>
            <input name="jobTitle" className="input" defaultValue={template?.jobTitle} placeholder="e.g. Bathroom remodel" maxLength={200} />
          </label>
          <label className="block">
            <span className="label">Materials budget</span>
            <input name="materialsBudget" className="input" inputMode="decimal" defaultValue={template?.materialsBudgetCents ? (template.materialsBudgetCents / 100).toFixed(2) : ""} />
          </label>
          <label className="block sm:col-span-2">
            <span className="label">Job notes</span>
            <textarea name="jobNotes" className="input" rows={3} defaultValue={template?.jobNotes} />
          </label>
          {labels.length > 0 && (
            <fieldset className="sm:col-span-2">
              <legend className="label">Labels</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {labels.map((l) => (
                  <label key={l.id} className="inline-flex items-center gap-1.5 text-sm">
                    <input type="checkbox" name="labelIds" value={l.id} defaultChecked={template?.labelIds.includes(l.id)} />
                    {l.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      </details>
      <ErrorText text={state?.error ?? error} />
      <div className="flex items-center gap-3">
        <button className={template ? "btn-secondary" : "btn-primary"} disabled={pending}>
          {pending ? "Saving…" : template ? "Save" : "Add checklist"}
        </button>
        {template && (
          <button type="button" className="text-sm text-gray-500 underline hover:text-red-700" disabled={deleting} onClick={() => confirm(`Delete the ${template.name} checklist? Jobs that already have it keep it.`) && start(async () => setError((await deleteChecklistAction(companyId, template.id)).error ?? ""))}>
            Delete
          </button>
        )}
      </div>
    </form>
  );
}
