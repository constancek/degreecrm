import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { LABEL_COLORS, labelClass } from "@/lib/job-label-colors";
import { saveCompanyCalendarAction, setCompanyCalendarActiveAction } from "./calendar-actions";

type Row = { id: string; name: string; color: string; active: boolean };

function Fields({ c }: { c?: Row }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label>
        <span className="label">Name</span>
        <input name="name" className="input" required maxLength={60} defaultValue={c?.name} placeholder="e.g. Crew A" />
      </label>
      <label>
        <span className="label">Colour</span>
        <select name="color" className="input" defaultValue={c?.color ?? "blue"}>
          {LABEL_COLORS.map((k) => (
            <option key={k} value={k}>
              {k[0]!.toUpperCase() + k.slice(1)}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

export function CompanyCalendarSettings({ companyId, name, calendars }: { companyId: string; name: string; calendars: Row[] }) {
  return (
    <section aria-label={`${name} calendars`} className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{name} calendars</h2>
          <p className="text-sm text-gray-600">
            Put schedule items and sales appointments on a calendar, then show or hide each one on the Job Schedule. Archiving one keeps it on old items.
          </p>
        </div>
        <FormDialog button="+ New calendar" className="btn-primary" title="New calendar" action={saveCompanyCalendarAction.bind(null, companyId, null)}>
          <Fields />
        </FormDialog>
      </div>
      {calendars.length === 0 ? (
        <p className="text-sm text-gray-500">No calendars yet.</p>
      ) : (
        <ul className="divide-y">
          {calendars.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="flex items-center gap-2">
                <span aria-hidden className={`inline-block size-3 ${labelClass(c.color)}`} />
                <span className={c.active ? "font-medium" : "text-gray-500 line-through"}>{c.name}</span>
                {!c.active && <span className="text-gray-500">archived</span>}
              </span>
              <span className="flex gap-2">
                <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title={`Edit ${c.name}`} action={saveCompanyCalendarAction.bind(null, companyId, c.id)}>
                  <Fields c={c} />
                </FormDialog>
                <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`${c.active ? "Archive" : "Restore"} ${c.name}`} action={setCompanyCalendarActiveAction.bind(null, companyId, c.id, !c.active)}>
                  {c.active ? "Archive" : "Restore"}
                </ActionButton>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
