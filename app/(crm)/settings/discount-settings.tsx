import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { discountValue } from "@/lib/services/discounts";
import { saveDiscountAction, setDiscountActiveAction } from "./discount-actions";

type Row = { id: string; name: string; percentBps: number | null; amountCents: number | null; active: boolean };

function Fields({ d }: { d?: Row }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="sm:col-span-2">
        <span className="label">Name (shown to the customer)</span>
        <input name="name" className="input" required maxLength={120} defaultValue={d?.name} placeholder="e.g. Veteran discount" />
      </label>
      <label>
        <span className="label">Off in</span>
        <select name="kind" className="input" defaultValue={d?.percentBps ? "percent" : "amount"}>
          <option value="percent">Percent of the subtotal</option>
          <option value="amount">Dollars</option>
        </select>
      </label>
      <label>
        <span className="label">How much</span>
        <input name="value" className="input" inputMode="decimal" required defaultValue={d ? (d.percentBps ? String(d.percentBps / 100) : ((d.amountCents ?? 0) / 100).toFixed(2)) : ""} placeholder="10" />
      </label>
    </div>
  );
}

export function DiscountSettings({ companyId, name, discounts }: { companyId: string; name: string; discounts: Row[] }) {
  return (
    <section aria-label={`${name} discounts`} className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{name}</h2>
          <p className="text-sm text-gray-600">Saved discounts to pick on a proposal. Changing one here never changes a proposal already made.</p>
        </div>
        <FormDialog button="+ New discount" className="btn-primary" title="New discount" action={saveDiscountAction.bind(null, companyId, null)}>
          <Fields />
        </FormDialog>
      </div>
      {discounts.length === 0 ? (
        <p className="text-sm text-gray-500">No saved discounts.</p>
      ) : (
        <ul className="divide-y">
          {discounts.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span className="flex items-center gap-3">
                <span className={d.active ? "font-medium" : "text-gray-500 line-through"}>{d.name}</span>
                <span className="text-gray-500">
                  {discountValue(d)}
                  {d.active ? "" : ", turned off"}
                </span>
              </span>
              <span className="flex gap-2">
                <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title={`Edit ${d.name}`} action={saveDiscountAction.bind(null, companyId, d.id)}>
                  <Fields d={d} />
                </FormDialog>
                <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`${d.active ? "Turn off" : "Turn on"} ${d.name}`} action={setDiscountActiveAction.bind(null, companyId, d.id, !d.active)}>
                  {d.active ? "Turn off" : "Turn on"}
                </ActionButton>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
