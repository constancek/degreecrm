"use client";

import { useActionState } from "react";
import { deleteEstimateTemplateAction, renameEstimateTemplateAction, saveEstimateTemplateAction, startFromTemplateAction } from "@/app/(crm)/proposals/actions";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";

function NameFields({ name = "", category = "", categories }: { name?: string; category?: string; categories: string[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label>
        <span className="label">Template name</span>
        <input name="name" className="input" required maxLength={120} defaultValue={name} placeholder="e.g. Furnace replacement" />
      </label>
      <label>
        <span className="label">Category (optional)</span>
        <input name="category" className="input" maxLength={60} defaultValue={category} list="estimate-template-categories" placeholder="e.g. Heating" />
        <datalist id="estimate-template-categories">
          {categories.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>
      </label>
    </div>
  );
}

export function SaveAsTemplateButton({ proposalId, categories }: { proposalId: string; categories: string[] }) {
  return (
    <FormDialog button="Save as template" title="Save as an estimate template" className="btn-secondary w-full" action={saveEstimateTemplateAction.bind(null, proposalId)}>
      <NameFields categories={categories} />
      <p className="text-sm text-gray-600">Keeps the three packages, their prices, add-ons, terms lists and payment schedule. Tax comes from each new address.</p>
    </FormDialog>
  );
}

export function RenameTemplateButton({ id, name, category, categories }: { id: string; name: string; category: string; categories: string[] }) {
  return (
    <FormDialog button="Rename" title={`Rename ${name}`} className="btn-secondary px-2 py-1 text-xs" action={renameEstimateTemplateAction.bind(null, id)}>
      <NameFields name={name} category={category} categories={categories} />
    </FormDialog>
  );
}

export function DeleteTemplateButton({ id, name }: { id: string; name: string }) {
  return (
    <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" label={`Delete ${name}`} ask={`Delete the template "${name}"? Estimates made from it stay as they are.`} action={() => deleteEstimateTemplateAction(id)}>
      Delete
    </ActionButton>
  );
}

type Option = { id: string; name: string; category: string; match: boolean };
export function StartFromTemplate({ leadId, templates }: { leadId: string; templates: Option[] }) {
  const [state, action, pending] = useActionState(startFromTemplateAction.bind(null, leadId), undefined);
  const groups = new Map<string, Option[]>();
  for (const t of [...templates.filter((t) => t.match), ...templates.filter((t) => !t.match)]) {
    const key = t.match ? t.category || "Other" : "Other trades";
    groups.set(key, [...(groups.get(key) ?? []), t]);
  }
  return (
    <form action={action} aria-label="Start from a template" className="card mt-4 space-y-3 p-4">
      <h2 className="font-semibold">Start from a template</h2>
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1">
          <span className="label">Template</span>
          <select name="templateId" className="input" required defaultValue="">
            <option value="" disabled>
              Pick a template…
            </option>
            {[...groups].map(([g, list]) => (
              <optgroup key={g} label={g}>
                {list.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        <button className="btn-primary" disabled={pending}>
          {pending ? "Starting…" : "Use template"}
        </button>
      </div>
      {state?.error && (
        <p role="alert" className="text-sm text-red-700">
          {state.error}
        </p>
      )}
      <p className="text-xs text-gray-500">Makes a draft with the template&apos;s packages and prices. Change anything before sending.</p>
    </form>
  );
}
