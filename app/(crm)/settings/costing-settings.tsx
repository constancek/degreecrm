import { FormDialog } from "@/components/ui/form-dialog";
import { saveCostingAction } from "./costing-actions";

type Row = { id: string; name: string; costingIncludesTax: boolean; laborBurdenBps: number };

export function CostingSettings({ companies }: { companies: Row[] }) {
  return (
    <section aria-label="Job costing" className="card space-y-3 p-4">
      <div>
        <h2 className="font-semibold">Job costing</h2>
        <p className="text-sm text-gray-600">
          A job&apos;s profit is its price minus materials, crew work and other costs. Choose whether that price counts the sales tax the customer
          pays. It changes the job cost cards and the job reports; invoices and proposals stay the same.
        </p>
      </div>
      <ul className="divide-y divide-gray-200">
        {companies.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div>
              <p className="font-medium">{c.name}</p>
              <p className="text-sm text-gray-600">
                {c.costingIncludesTax ? "Price includes sales tax" : "Price before sales tax"}, {c.laborBurdenBps ? `${c.laborBurdenBps / 100}% burden on employee wages` : "no burden on employee wages"}
              </p>
            </div>
            <FormDialog button="Change" title={`Job costing for ${c.name}`} className="btn-secondary" action={saveCostingAction.bind(null, c.id)}>
              <fieldset className="space-y-2">
                <legend className="label">Measure profit against</legend>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="price" value="before_tax" defaultChecked={!c.costingIncludesTax} /> The price before sales tax
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="radio" name="price" value="with_tax" defaultChecked={c.costingIncludesTax} /> The price including sales tax
                </label>
              </fieldset>
              <label className="block">
                <span className="label">Burden on employee wages (%)</span>
                <input name="burden" inputMode="decimal" defaultValue={c.laborBurdenBps / 100} className="input mt-1 w-28" />
                <span className="mt-1 block text-xs text-gray-600">Payroll taxes and insurance on top of the wage. Counts for hours logged from now on.</span>
              </label>
            </FormDialog>
          </li>
        ))}
      </ul>
    </section>
  );
}
