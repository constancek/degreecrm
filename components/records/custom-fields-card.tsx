import { FormDialog } from "@/components/ui/form-dialog";
import { saveRecordFieldsAction } from "@/app/(crm)/custom-field-actions";
import type { FieldRecord, FieldView } from "@/lib/services/custom-fields";

/** "More details" on a customer, job, lead or deal: the owner's custom fields. Nothing shows if the company has none. */
export function CustomFieldsCard({ record, id, fields, canEdit, className = "card p-4" }: { record: FieldRecord; id: string; fields: FieldView[]; canEdit: boolean; className?: string }) {
  if (!fields.length) return null;
  const companies = new Set(fields.map((f) => f.company));
  const label = (f: FieldView) => (companies.size > 1 ? `${f.label} (${f.company})` : f.label);
  return (
    <section aria-label="More details" className={className}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold">More details</h2>
        {canEdit && (
          <FormDialog button="Edit" title="More details" className="btn-secondary px-2 py-1 text-xs" action={saveRecordFieldsAction.bind(null, record, id)}>
            {fields.map((f) => (
              <FieldInput key={f.id} f={f} label={label(f)} />
            ))}
          </FormDialog>
        )}
      </div>
      <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        {fields.map((f) => (
          <div key={f.id} className="contents">
            <dt className="text-gray-600">{label(f)}</dt>
            <dd className={f.shown ? "break-words" : "text-gray-400"}>{f.shown || "Not set"}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function FieldInput({ f, label }: { f: FieldView; label: string }) {
  const name = `cf_${f.id}`;
  return (
    <label className="block">
      <span className="label">{label}</span>
      {f.kind === "yesno" || f.kind === "choice" ? (
        <select name={name} className="input" defaultValue={f.value}>
          <option value="">Not set</option>
          {(f.kind === "yesno" ? ["yes", "no"] : f.value && !f.options.includes(f.value) ? [...f.options, f.value] : f.options).map((o) => (
            <option key={o} value={o}>
              {f.kind === "yesno" ? (o === "yes" ? "Yes" : "No") : o}
            </option>
          ))}
        </select>
      ) : (
        <input name={name} className="input" type={f.kind === "date" ? "date" : "text"} inputMode={f.kind === "number" ? "decimal" : undefined} maxLength={500} defaultValue={f.value} />
      )}
    </label>
  );
}
