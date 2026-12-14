import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { LABEL_COLORS, labelClass } from "@/lib/job-label-colors";
import { addUsualLabelsAction, deleteJobLabelAction, saveJobLabelAction } from "../job-extras-actions";

type Label = { id: string; name: string; color: string; _count: { jobs: number; deals: number; leads: number } };

function LabelFields({ v }: { v?: { name: string; color: string } }) {
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="label">Name</span>
        <input name="name" className="input" required maxLength={40} defaultValue={v?.name} placeholder="e.g. Permit pending" />
      </label>
      <fieldset>
        <legend className="label">Color</legend>
        <div className="flex flex-wrap gap-2">
          {LABEL_COLORS.map((c) => (
            <label key={c} className={`flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 has-[:checked]:ring-2 has-[:checked]:ring-gray-900 ${labelClass(c)}`}>
              <input type="radio" name="color" value={c} defaultChecked={(v?.color ?? "gray") === c} className="sr-only" />
              {c}
            </label>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

export function JobLabelSettings({ companyId, name, service = false, labels }: { companyId: string; name: string; service?: boolean; labels: Label[] }) {
  return (
    <section aria-label={`${name} job labels`} className="card space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{name}</h2>
          <p className="text-sm text-gray-600">
            {service ? "Colored tags the office puts on leads. They show on the lead and its pipeline card." : "Colored tags the office puts on jobs and deals. They show on the job or deal, both pipelines and the jobs list."}
          </p>
        </div>
        <div className="flex gap-2">
          {labels.length === 0 && !service && (
            <ActionButton className="btn-secondary" action={addUsualLabelsAction.bind(null, companyId)}>
              Add DripJobs&apos; usual labels
            </ActionButton>
          )}
          <FormDialog button="+ New label" className="btn-primary" title="New job label" action={saveJobLabelAction.bind(null, companyId, null)}>
            <LabelFields />
          </FormDialog>
        </div>
      </div>
      {labels.length === 0 ? (
        <p className="rounded-md bg-gray-50 p-3 text-sm text-gray-600">No labels yet.</p>
      ) : (
        <ul className="divide-y divide-gray-100">
          {labels.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="flex items-center gap-3">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${labelClass(l.color)}`}>{l.name}</span>
                <span className="text-xs text-gray-500">
                  {service
                    ? `${l._count.leads} ${l._count.leads === 1 ? "lead" : "leads"}`
                    : `${l._count.jobs} ${l._count.jobs === 1 ? "job" : "jobs"} · ${l._count.deals} ${l._count.deals === 1 ? "deal" : "deals"}`}
                </span>
              </span>
              <span className="flex gap-2">
                <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title={`Edit ${l.name}`} action={saveJobLabelAction.bind(null, companyId, l.id)}>
                  <LabelFields v={l} />
                </FormDialog>
                <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" label={`Delete ${l.name}`} ask={l._count.jobs + l._count.deals + l._count.leads ? `Delete ${l.name}? It comes off everything it's on.` : `Delete ${l.name}?`} action={deleteJobLabelAction.bind(null, companyId, l.id)}>
                  Delete
                </ActionButton>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
