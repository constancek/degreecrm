import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import type { Board, CustomColumn } from "@/lib/services/pipeline-stages";
import { deleteCustomColumnAction, moveCustomColumnAction, saveCustomColumnAction } from "./custom-column-actions";

type Props = { companyId: string; companyName: string; board: Board; columns: CustomColumn[]; stages: { id: string; label: string }[] };

function Fields({ stages, v }: { stages: Props["stages"]; v?: CustomColumn }) {
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="label">Column name</span>
        <input name="name" className="input mt-1" defaultValue={v?.name} maxLength={40} required />
      </label>
      <label className="block">
        <span className="label">Goes after</span>
        <select name="after" className="input mt-1" defaultValue={v?.after ?? stages[0]?.id}>
          {stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

/** The owner's own columns on one company's board. */
export function CustomColumnSettings({ companyId, companyName, board, columns, stages }: Props) {
  const label = (id: string) => stages.find((s) => s.id === id)?.label ?? id;
  return (
    <section aria-label={`${companyName} columns of your own`} className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{companyName}: columns of your own</h2>
          <p className="text-sm text-gray-600">
            Add a column to the {board === "lead" ? "pipeline" : "sales pipeline"} board, for example &ldquo;Waiting on financing&rdquo;. A card you move
            there keeps its stage, so the texts and automatic moves of that stage work as before and moving it never texts anyone. Any stage change takes
            the card out. Removing a column puts its cards back in their stage&apos;s column.
          </p>
        </div>
        <FormDialog button="+ Add column" title={`New column on the ${companyName} board`} className="btn-primary" action={saveCustomColumnAction.bind(null, companyId, board, null)}>
          <Fields stages={stages} />
        </FormDialog>
      </div>
      {columns.length === 0 ? (
        <p className="text-sm text-gray-600">No columns of your own yet.</p>
      ) : (
        <ul className="divide-y divide-gray-200">
          {columns.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <p className="font-medium">{c.name}</p>
                <p className="text-sm text-gray-600">After {label(c.after)}</p>
              </div>
              <div className="flex flex-wrap gap-1">
                <FormDialog button="Edit" title={`Edit ${c.name}`} className="btn-secondary px-2 py-1 text-xs" action={saveCustomColumnAction.bind(null, companyId, board, c.id)}>
                  <Fields stages={stages} v={c} />
                </FormDialog>
                <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Move ${c.name} left`} action={moveCustomColumnAction.bind(null, companyId, board, c.id, "up")}>
                  ←
                </ActionButton>
                <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Move ${c.name} right`} action={moveCustomColumnAction.bind(null, companyId, board, c.id, "down")}>
                  →
                </ActionButton>
                <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" ask={`Remove the column "${c.name}"? Its cards go back to their stage's column.`} action={deleteCustomColumnAction.bind(null, companyId, board, c.id)}>
                  Remove
                </ActionButton>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
