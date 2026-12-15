import { EVENT_COLORS, eventColorHex, eventColorName } from "@/lib/appointment-types";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { deleteCrewAction, saveCrewAction } from "../crews-actions";

type Crew = { id: string; name: string; color: string; _count: { jobs: number } };

function CrewFields({ crew }: { crew?: Crew }) {
  return (
    <>
      <label className="block">
        <span className="label">Crew name</span>
        <input name="name" required maxLength={80} defaultValue={crew?.name} className="input mt-1 w-full" />
      </label>
      <label className="block">
        <span className="label">Crew colour</span>
        <select name="color" defaultValue={crew?.color ?? "purple"} className="input mt-1 w-full">
          {EVENT_COLORS.map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

/** Settings -> Crews (DripJobs "Crews"): name + colour, Add New Crew, Edit, Delete. */
export function CrewListSettings({ companyId, name, crews }: { companyId: string; name: string; crews: Crew[] }) {
  return (
    <section aria-label={`${name} crews`} className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{name}: crews</h2>
          <p className="text-sm text-gray-600">Put a crew on a job from the job page; the Jobs pipeline shows it on the card and filters by it.</p>
        </div>
        <FormDialog button="Add New Crew" title="Crew" className="btn-primary" action={saveCrewAction.bind(null, companyId, null)}>
          <CrewFields />
        </FormDialog>
      </div>
      {crews.length === 0 ? (
        <p className="text-sm text-gray-600">No crews yet.</p>
      ) : (
        <table className="w-full text-sm">
          <thead className="border-b border-gray-200 text-left text-gray-600">
            <tr>
              <th className="py-2 font-medium">Name</th>
              <th className="py-2 font-medium">Crew colour</th>
              <th className="py-2 font-medium">Jobs</th>
              <th className="py-2 text-right font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {crews.map((c) => (
              <tr key={c.id} className="border-b border-gray-100 last:border-0">
                <td className="py-2">
                  <span className="border-l-4 pl-2" style={{ borderLeftColor: eventColorHex(c.color) }}>
                    {c.name}
                  </span>
                </td>
                <td className="py-2" style={{ color: eventColorHex(c.color) }}>
                  {eventColorName(c.color)}
                </td>
                <td className="py-2 tabular-nums">{c._count.jobs}</td>
                <td className="py-2">
                  <span className="flex justify-end gap-2">
                    <FormDialog button="Edit" title="Crew" action={saveCrewAction.bind(null, companyId, c.id)}>
                      <CrewFields crew={c} />
                    </FormDialog>
                    <ActionButton action={deleteCrewAction.bind(null, companyId, c.id)} ask={`Delete ${c.name}?${c._count.jobs ? ` Its ${c._count.jobs} job${c._count.jobs === 1 ? "" : "s"} go back to "No crew assigned".` : ""}`}>
                      Delete
                    </ActionButton>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
