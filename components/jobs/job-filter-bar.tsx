import Link from "next/link";
import { AutoSubmitSelect } from "@/components/sales/auto-submit";
import { JOB_COLUMNS } from "@/lib/job-stages";
import { jobFiltersQuery, type JobFilters } from "@/lib/jobs-list";
import { DATE_RANGES } from "@/lib/sales-list";
import { deleteViewAction, saveViewAction } from "@/app/(crm)/sales-list-actions";

type Option = { id: string; name: string };

/**
 * DripJobs' filter row on the Jobs Pipeline and Jobs List: preset, salesperson, project manager, crew, label, stage (list),
 * lead source, created (list) and changed dates, Show archived (list). Plain GET forms: the address holds the filters.
 * `keep` = the page's other parameters (columns, sort…). Presets are shared by both pages.
 */
export function JobFilterBar({
  path,
  companyId,
  f,
  preset,
  presets,
  salespeople,
  pms,
  crews,
  labels,
  sources,
  keep = {},
}: {
  path: "/jobs" | "/jobs/board";
  companyId: string;
  f: JobFilters;
  preset: string;
  presets: Option[];
  salespeople: Option[];
  pms: Option[];
  crews: Option[];
  labels: Option[];
  sources: string[];
  keep?: Record<string, string>;
}) {
  const list = path === "/jobs";
  const kept = Object.entries(keep).filter(([, v]) => v);
  const hidden = kept.map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />);
  const keepQs = new URLSearchParams(kept).toString();
  const fq = jobFiltersQuery(f);
  const back = `${path}?${[keepQs, preset ? `preset=${preset}` : fq].filter(Boolean).join("&")}`;
  const sel = "input mt-1 block w-auto min-w-36 py-1.5 text-sm";
  const pick = (label: string, name: keyof JobFilters, all: string, none: string | null, options: Option[]) => (
    <label className="block text-xs text-gray-600">
      {label}
      <select name={name} defaultValue={String(f[name])} className={sel}>
        <option value="">{all}</option>
        {none && <option value="none">{none}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  );
  const dates = DATE_RANGES.filter(([k]) => k).map(([id, name]) => ({ id, name }));
  return (
    <section aria-label="Filters" className="mt-3 border border-gray-200 bg-gray-50/60 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <form action={path}>
          {hidden}
          <label className="block text-xs text-gray-600">
            Filter preset
            <AutoSubmitSelect key={preset} name="preset" defaultValue={preset} className={sel}>
              <option value="">Default</option>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </AutoSubmitSelect>
          </label>
        </form>
        <form key={fq} action={path} aria-label="Filter jobs" className="contents">
          {hidden}
          {pick("Salesperson", "salesperson", "All salespeople", "No salesperson", salespeople)}
          {pick("Project manager", "pm", "All project managers", "No project manager", pms)}
          {pick("Crew", "crew", "All crews", "No crew assigned", crews)}
          {pick("Label", "label", "All labels", "No label", labels)}
          {list && pick("Job stage", "stage", "All job stages", null, [...JOB_COLUMNS.map((c) => ({ id: c.key, name: c.label })), { id: "cancelled", name: "Cancelled" }])}
          {pick("Lead source", "source", "All lead sources", "No lead source", sources.map((s) => ({ id: s, name: s })))}
          {list && pick("Created", "created", "Anytime", null, dates)}
          {pick("Changed", "changed", "Anytime", null, dates)}
          {list && (
            <>
              <label className="block text-xs text-gray-600">
                Search
                <input name="q" type="search" defaultValue={f.q} className={sel} placeholder="Job, customer, street" />
              </label>
              <label className="flex items-center gap-2 pb-2 text-sm">
                <input type="checkbox" name="archived" value="1" defaultChecked={f.archived} /> Show archived
              </label>
            </>
          )}
          <button className="btn-primary px-5 py-1.5">Go</button>
          <Link href={`${path}${keepQs ? `?${keepQs}` : ""}`} className="btn-secondary py-1.5">
            Reset
          </Link>
        </form>
      </div>
      {(fq || preset) && (
        <div className="mt-2 text-sm">
          {preset ? (
            <form action={deleteViewAction.bind(null, preset)}>
              <input type="hidden" name="back" value={back} />
              <button className="text-red-700 underline">Delete this preset</button>
            </form>
          ) : (
            <details>
              <summary className="cursor-pointer text-brand underline">Save these filters as a preset</summary>
              <form action={saveViewAction.bind(null, companyId, "job_filters")} aria-label="Save preset" className="mt-2 flex flex-wrap items-end gap-2">
                <input type="hidden" name="filters" value={fq} />
                <input type="hidden" name="back" value={back} />
                <label className="block text-xs text-gray-600">
                  Preset name
                  <input name="name" required maxLength={60} className={sel} />
                </label>
                <button className="btn-secondary py-1.5">Save preset</button>
              </form>
            </details>
          )}
        </div>
      )}
    </section>
  );
}
