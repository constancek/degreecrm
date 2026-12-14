import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { FIELD_KINDS, KIND_LABEL, RECORD_LABEL, type FieldKind, type FieldRecord } from "@/lib/services/custom-fields";
import { saveCustomFieldAction, setCustomFieldActiveAction } from "../custom-field-actions";

type Field = { id: string; record: string; label: string; kind: string; options: string[]; active: boolean };

export function CustomFieldSettings({ companyId, name, records, fields }: { companyId: string; name: string; records: FieldRecord[]; fields: Field[] }) {
  return (
    <section aria-label={`${name} custom fields`} className="card space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{name}</h2>
          <p className="text-sm text-gray-600">Extra details the office fills in under &ldquo;More details&rdquo; on {records.map((r) => RECORD_LABEL[r].toLowerCase()).join(", ")}.</p>
        </div>
        <FormDialog button="+ New field" className="btn-primary" title="New custom field" action={saveCustomFieldAction.bind(null, companyId, null)}>
          <label className="block">
            <span className="label">Goes on</span>
            <select name="record" className="input" defaultValue={records[0]}>
              {records.map((r) => (
                <option key={r} value={r}>
                  {RECORD_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Name</span>
            <input name="label" className="input" required maxLength={60} placeholder="e.g. Gate code" />
          </label>
          <label className="block">
            <span className="label">Type</span>
            <select name="kind" className="input" defaultValue="text">
              {FIELD_KINDS.map((k) => (
                <option key={k} value={k}>
                  {KIND_LABEL[k]}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Choices, one per line (only for &ldquo;Pick from a list&rdquo;)</span>
            <textarea name="options" className="input" rows={4} />
          </label>
        </FormDialog>
      </div>
      {records.map((r) => {
        const list = fields.filter((f) => f.record === r);
        return (
          <div key={r}>
            <h3 className="text-sm font-semibold">{RECORD_LABEL[r]}</h3>
            {list.length === 0 ? (
              <p className="mt-1 text-sm text-gray-500">No fields.</p>
            ) : (
              <ul className="mt-1 divide-y">
                {list.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span className="flex items-center gap-3">
                      <span className={f.active ? "font-medium" : "text-gray-500 line-through"}>{f.label}</span>
                      <span className="text-xs text-gray-500">
                        {KIND_LABEL[f.kind as FieldKind] ?? f.kind}
                        {f.kind === "choice" ? `: ${f.options.join(", ")}` : ""}
                        {f.active ? "" : ", turned off"}
                      </span>
                    </span>
                    <span className="flex gap-2">
                      <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title={`Edit ${f.label}`} action={saveCustomFieldAction.bind(null, companyId, f.id)}>
                        <input type="hidden" name="record" value={f.record} />
                        <input type="hidden" name="kind" value={f.kind} />
                        <label className="block">
                          <span className="label">Name</span>
                          <input name="label" className="input" required maxLength={60} defaultValue={f.label} />
                        </label>
                        {f.kind === "choice" && (
                          <label className="block">
                            <span className="label">Choices, one per line</span>
                            <textarea name="options" className="input" rows={5} defaultValue={f.options.join("\n")} />
                          </label>
                        )}
                        <p className="text-sm text-gray-600">The type can&apos;t change. To use a different type, turn this field off and add a new one.</p>
                      </FormDialog>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`${f.active ? "Turn off" : "Turn on"} ${f.label}`} action={setCustomFieldActiveAction.bind(null, companyId, f.id, !f.active)}>
                        {f.active ? "Turn off" : "Turn on"}
                      </ActionButton>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}
