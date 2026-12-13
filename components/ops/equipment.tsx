"use client";

import { saveEquipmentAction } from "@/app/(crm)/customer-actions";
import { Field, FormDialog } from "@/components/ui/form-dialog";
import { formatYmd } from "@/lib/format";

export type EquipmentRow = { id: string; kind: string; make: string; model: string; serial: string; location: string; installedOn: string | null; lastServicedOn: string | null; warrantyUntil: string | null; notes: string; removed: boolean };
const KINDS = ["Furnace", "Air conditioner", "Heat pump", "Air handler", "Mini split", "Boiler", "Thermostat", "Water heater", "Tankless water heater", "Sump pump", "Water softener", "Electrical panel", "Generator", "EV charger"];

/** What's installed at one address. Office staff see it on the customer, techs on the visit. */
export function EquipmentList({ propertyId, items, today }: { propertyId: string; items: EquipmentRow[]; today: string }) {
  const here = items.filter((e) => !e.removed);
  const gone = items.filter((e) => e.removed);
  return (
    <div className="space-y-2">
      <ul className="divide-y text-sm">
        {here.map((e) => (
          <Item key={e.id} propertyId={propertyId} item={e} today={today} />
        ))}
      </ul>
      <FormDialog button="Add equipment" title="Add equipment" action={saveEquipmentAction.bind(null, propertyId, undefined)}>
        <EquipmentFields />
      </FormDialog>
      {gone.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-gray-600">Taken out ({gone.length})</summary>
          <ul className="divide-y">
            {gone.map((e) => (
              <Item key={e.id} propertyId={propertyId} item={e} today={today} />
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Item({ propertyId, item: e, today }: { propertyId: string; item: EquipmentRow; today: string }) {
  const name = [e.make, e.kind].filter(Boolean).join(" ");
  const dates = [e.installedOn && `installed ${formatYmd(e.installedOn)}`, e.lastServicedOn && `last serviced ${formatYmd(e.lastServicedOn)}`, e.warrantyUntil && (e.warrantyUntil < today ? `warranty ended ${formatYmd(e.warrantyUntil)}` : `warranty until ${formatYmd(e.warrantyUntil)}`)].filter(Boolean).join(", ");
  return (
    <li className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <span className="font-medium">{name}</span>
        {e.location && <span className="text-gray-600"> in {e.location}</span>}
        {(e.model || e.serial) && <div className="break-all text-gray-600">{[e.model && `Model ${e.model}`, e.serial && `Serial ${e.serial}`].filter(Boolean).join(", ")}</div>}
        {dates && <div className="text-gray-500">{dates}</div>}
        {e.notes && <div className="whitespace-pre-line text-gray-700">{e.notes}</div>}
      </div>
      <FormDialog button="Edit" title={`Edit ${name}`} className="text-brand underline pointer-coarse:py-2" action={saveEquipmentAction.bind(null, propertyId, e.id)}>
        <EquipmentFields item={e} />
      </FormDialog>
    </li>
  );
}

function EquipmentFields({ item }: { item?: EquipmentRow }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="What it is" name="kind" list="equipment-kinds" required maxLength={80} defaultValue={item?.kind} />
      <datalist id="equipment-kinds">
        {KINDS.map((k) => (
          <option key={k} value={k} />
        ))}
      </datalist>
      <Field label="Where" name="location" maxLength={80} defaultValue={item?.location} placeholder="Basement, roof" />
      <Field label="Make" name="make" maxLength={80} defaultValue={item?.make} />
      <Field label="Model" name="model" maxLength={80} defaultValue={item?.model} />
      <Field label="Serial number" name="serial" maxLength={80} defaultValue={item?.serial} />
      <Field label="Installed" name="installedOn" type="date" defaultValue={item?.installedOn ?? ""} />
      <Field label="Last serviced" name="lastServicedOn" type="date" defaultValue={item?.lastServicedOn ?? ""} />
      <Field label="Warranty until" name="warrantyUntil" type="date" defaultValue={item?.warrantyUntil ?? ""} />
      <label className="sm:col-span-2">
        <span className="label">Notes</span>
        <textarea name="notes" rows={2} maxLength={2000} className="input" defaultValue={item?.notes} />
      </label>
      {item && (
        <label className="flex min-h-9 items-center gap-2 text-sm">
          <input type="checkbox" name="removed" defaultChecked={item.removed} /> Taken out or replaced
        </label>
      )}
    </div>
  );
}
