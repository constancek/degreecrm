"use client";

import { useState, useTransition } from "react";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { deleteChecklistAction, saveChecklistAction } from "../../work-actions";

export function ChecklistForm({ companyId, template }: { companyId: string; template?: { id: string; name: string; text: string } }) {
  const { state, pending, onSubmit } = useKeepForm(saveChecklistAction.bind(null, companyId, template?.id));
  const [deleting, start] = useTransition();
  const [error, setError] = useState("");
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
