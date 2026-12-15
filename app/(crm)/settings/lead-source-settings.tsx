import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { addUsualSourcesAction, saveLeadSourceAction, setLeadSourceActiveAction, setLeadSourceInternalAction } from "./lead-source-actions";

type Source = { id: string; name: string; active: boolean; internal: boolean; used: number };

function NameField({ value }: { value?: string }) {
  return (
    <label className="block">
      <span className="label">Name</span>
      <input name="name" className="input" required maxLength={60} defaultValue={value} placeholder="e.g. Google search" />
    </label>
  );
}

export function LeadSourceSettings({ companyId, name, service, sources }: { companyId: string; name: string; service: boolean; sources: Source[] }) {
  const unit = (n: number) => (service ? `${n} ${n === 1 ? "lead" : "leads"}` : `${n} ${n === 1 ? "deal" : "deals"}`);
  return (
    <section aria-label={`${name} lead sources`} className="card space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{name}</h2>
          <p className="text-sm text-gray-600">
            {service
              ? "Offered as “Heard about us” on new leads and the lead page; the sales report adds them up."
              : "Offered as you type a deal’s Lead source (any other wording is still allowed)."}{" "}
            Renaming one renames it on the {service ? "leads" : "deals"} that have it; turning one off keeps it on them.
            {service ? "" : " “Office only” sources aren’t offered to customers on booking forms."}
          </p>
        </div>
        <div className="flex gap-2">
          {sources.length === 0 && (
            <ActionButton className="btn-secondary" action={addUsualSourcesAction.bind(null, companyId)}>
              Add the usual sources
            </ActionButton>
          )}
          <FormDialog button="+ New source" className="btn-primary" title="New lead source" action={saveLeadSourceAction.bind(null, companyId, null)}>
            <NameField />
          </FormDialog>
        </div>
      </div>
      {sources.length === 0 ? (
        <p className="bg-gray-50 p-3 text-sm text-gray-600">No sources yet.</p>
      ) : (
        <ul className="divide-y">
          {sources.map((s) => (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="flex items-center gap-3">
                <span className={s.active ? "font-medium" : "text-gray-500 line-through"}>{s.name}</span>
                <span className="text-xs text-gray-500">
                  {unit(s.used)}
                  {s.active ? "" : ", turned off"}
                  {!service && s.internal ? ", office only" : ""}
                </span>
              </span>
              <span className="flex gap-2">
                <FormDialog button="Rename" className="btn-secondary px-2 py-1 text-xs" title={`Rename ${s.name}`} action={saveLeadSourceAction.bind(null, companyId, s.id)}>
                  <NameField value={s.name} />
                  {s.used > 0 && <p className="text-sm text-gray-600">The new name also goes on the {unit(s.used)} that have it.</p>}
                </FormDialog>
                {!service && (
                  <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`${s.internal ? "Show customers" : "Make office only:"} ${s.name}`} action={setLeadSourceInternalAction.bind(null, companyId, s.id, !s.internal)}>
                    {s.internal ? "Show customers" : "Office only"}
                  </ActionButton>
                )}
                <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`${s.active ? "Turn off" : "Turn on"} ${s.name}`} action={setLeadSourceActiveAction.bind(null, companyId, s.id, !s.active)}>
                  {s.active ? "Turn off" : "Turn on"}
                </ActionButton>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
