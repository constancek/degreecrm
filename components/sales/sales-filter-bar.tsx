import Link from "next/link";
import { AutoSubmitSelect } from "@/components/sales/auto-submit";
import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import { DATE_RANGES, filtersQuery, type SalesFilters } from "@/lib/sales-list";
import { deleteViewAction, saveViewAction } from "@/app/(crm)/sales-list-actions";

type Option = { id: string; name: string };

/**
 * DripJobs' filter row on the Sales Pipeline and Sales List: preset, salesperson, label, stage, source, created and
 * changed dates (and Show archived on the list). Plain GET forms: the address holds the filters, so links and the
 * back button keep them. `keep` = other parameters of the page (pipeline, columns, sort…).
 */
export function SalesFilterBar({
  path,
  companyId,
  f,
  preset,
  presets,
  owners,
  labels,
  sources,
  keep = {},
  listOnly = false,
}: {
  path: "/sales" | "/sales/list";
  companyId: string;
  f: SalesFilters;
  preset: string;
  presets: Option[];
  owners: Option[];
  labels: Option[];
  sources: string[];
  keep?: Record<string, string>;
  listOnly?: boolean;
}) {
  const kept = Object.entries(keep).filter(([, v]) => v);
  const hidden = kept.map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  const keepQs = new URLSearchParams(kept).toString();
  const fq = filtersQuery(f);
  const back = `${path}?${[keepQs, preset ? `preset=${preset}` : fq].filter(Boolean).join("&")}`;
  const sel = "input w-auto min-w-36 py-1.5 text-sm";
  return (
    <section aria-label="Filters" className="mt-3 rounded-lg border border-gray-200 bg-gray-50/60 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <form action={path}>
          {hidden}
          <label className="block text-xs text-gray-600">
            Filter preset
            <AutoSubmitSelect key={preset} name="preset" defaultValue={preset} className={`${sel} mt-1 block`}>
              <option value="">Default</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </AutoSubmitSelect>
          </label>
          <noscript>
            <button className="btn-secondary">Use</button>
          </noscript>
        </form>
        <form key={fq} action={path} aria-label="Filter deals" className="flex flex-wrap items-end gap-3">
          {hidden}
          <label className="block text-xs text-gray-600">
            Salesperson
            <select name="owner" defaultValue={f.owner} className={`${sel} mt-1 block`}>
              <option value="">All salespeople</option>
              <option value="none">Nobody</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-gray-600">
            Labels
            <select name="label" defaultValue={f.label} className={`${sel} mt-1 block`}>
              <option value="">All labels</option>
              {labels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-gray-600">
            Deal stage
            <select name="stage" defaultValue={f.stage} className={`${sel} mt-1 block`}>
              <option value="">All deal stages</option>
              {Object.entries(DEAL_STAGE_LABEL)
                .filter(([k]) => listOnly || k !== "won")
                .map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
            </select>
          </label>
          <label className="block text-xs text-gray-600">
            Lead source
            <select name="source" defaultValue={f.source} className={`${sel} mt-1 block`}>
              <option value="">All lead sources</option>
              {sources.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-gray-600">
            Created date
            <select name="created" defaultValue={f.created} className={`${sel} mt-1 block`}>
              {DATE_RANGES.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-gray-600">
            Changed date
            <select name="changed" defaultValue={f.changed} className={`${sel} mt-1 block`}>
              {DATE_RANGES.map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-xs text-gray-600">
            Search
            <input name="q" type="search" defaultValue={f.q} className={`${sel} mt-1 block`} placeholder="Name, deal, phone…" />
          </label>
          {listOnly && (
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" name="archived" value="1" defaultChecked={f.archived} /> Show archived
            </label>
          )}
          <button className="btn-primary px-5 py-1.5">Go</button>
          <Link href={`${path}${keepQs ? `?${keepQs}` : ""}`} className="btn-secondary py-1.5">
            Reset
          </Link>
        </form>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
        {fq && !preset && (
          <details>
            <summary className="cursor-pointer text-brand underline">Save these filters as a preset</summary>
            <form action={saveViewAction.bind(null, companyId, "sales_filters")} aria-label="Save preset" className="mt-2 flex flex-wrap items-end gap-2">
              <input type="hidden" name="filters" value={fq} />
              <input type="hidden" name="back" value={back} />
              <label className="block text-xs text-gray-600">
                Preset name
                <input name="name" required maxLength={60} className={`${sel} mt-1 block`} />
              </label>
              <button className="btn-secondary py-1.5">Save preset</button>
            </form>
          </details>
        )}
        {preset && (
          <form action={deleteViewAction.bind(null, preset)}>
            <input type="hidden" name="back" value={back} />
            <button className="text-red-700 underline">Delete this preset</button>
          </form>
        )}
      </div>
    </section>
  );
}
