import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { formatYmd } from "@/lib/format";
import { FILTERS, REPORTS, isReport, parseReport, type Column, type ReportKey } from "@/lib/metrics";
import { formatCents } from "@/lib/money";
import { easternYmd } from "@/lib/services/dispatch";
import { runReport } from "@/lib/services/metrics";
import { DateFields } from "./date-fields";

export const metadata: Metadata = { title: "Sales reports" };
const PER = 50;

/** Bulldog's five sales reports (DripJobs "Reports"): pick one, filter it, download it. */
export default async function SalesReportsPage({ searchParams }: PageProps<"/metrics/reports">) {
  const { user, current } = await companyScope();
  if (user.role !== "owner") redirect("/home");
  if (current.kind !== "remodel") redirect("/reports");
  const sp = await searchParams;
  const key = typeof sp.report === "string" && isReport(sp.report) ? sp.report : null;
  return (
    <div className="w-full space-y-4 p-4 sm:p-6">
      <div>
        <Link href="/metrics" className="text-sm text-brand underline">
          Metrics
        </Link>
        <h1 className="text-3xl font-semibold tracking-tight">Sales reports</h1>
        <p className="text-sm text-gray-600">
          Money received, money owed and job profit are in{" "}
          <Link href="/reports" className="underline">
            Reports
          </Link>
          .
        </p>
      </div>
      <nav aria-label="Report" className="flex flex-wrap gap-2 text-sm">
        {(Object.keys(REPORTS) as ReportKey[]).map((k) => (
          <Link key={k} href={`/metrics/reports?report=${k}`} aria-current={k === key ? "page" : undefined} className={`border px-3 py-2 ${k === key ? "border-gray-900 bg-gray-900 font-semibold text-white" : "border-gray-300 hover:bg-gray-100"}`}>
            {REPORTS[k].label}
          </Link>
        ))}
      </nav>
      {key ? <Report user={user} companyId={current.id} reportKey={key} sp={sp} /> : <p className="text-sm text-gray-600">Pick a report to see it.</p>}
    </div>
  );
}

async function Report({ user, companyId, reportKey: key, sp }: { user: Parameters<typeof runReport>[0]; companyId: string; reportKey: ReportKey; sp: Record<string, string | string[] | undefined> }) {
  const today = easternYmd(new Date());
  const q = parseReport(key, sp, today);
  const r = await runReport(user, companyId, key, q);
  const def = REPORTS[key];
  const columns: readonly Column[] = def.columns;
  const pages = Math.max(1, Math.ceil(r.rows.length / PER));
  const page = Math.min(pages, Math.max(1, Math.floor(Number(sp.page)) || 1));
  const query = new URLSearchParams({ report: key, ...q.filters, ...(q.range === "custom" ? { from: q.span!.from, to: q.span!.to } : q.range ? { range: q.range } : {}) });
  const show = (c: Column, v: string | number | undefined) => (v === undefined || v === "" ? "" : c.kind === "money" ? formatCents(Number(v), { cents: true }) : c.kind === "date" ? formatYmd(String(v)) : String(v));
  const right = (c: Column) => (c.kind === "money" || c.kind === "number" ? "text-right tabular-nums" : "text-left");
  const at = (p: number) => `/metrics/reports?${new URLSearchParams([...query, ["page", String(p)]])}`;
  return (
    <>
      <form key={query.toString()} aria-label="Report filters" className="flex flex-wrap items-end gap-3 border border-gray-200 bg-gray-50 p-3 text-sm [&_.input]:w-auto [&_.input]:max-w-56">
        <input type="hidden" name="report" value={key} />
        {def.filters.map((f) => (
          <label key={f}>
            <span className="label">{FILTERS[f]}</span>
            <select name={f} defaultValue={q.filters[f] ?? ""} className="input">
              <option value="">All</option>
              {r.options[f]!.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
          </label>
        ))}
        <DateFields range={q.range} from={q.span?.from ?? ""} to={q.span?.to ?? today} />
        <button className="btn-primary">Apply</button>
        <Link href={`/metrics/reports?report=${key}`} className="btn-secondary">
          Reset
        </Link>
      </form>
      <section aria-label={def.label} className="card p-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">{def.label}</h2>
            <p className="text-sm text-gray-600">{def.about}</p>
            <p className="mt-2 font-semibold" data-testid="report-total">
              {r.rows.length} {def.noun[r.rows.length === 1 ? 0 : 1]}
              {r.totalCents !== null && `, ${formatCents(r.totalCents, { cents: true })}`}
            </p>
          </div>
          {r.rows.length > 0 && (
            <a href={`/metrics/reports/export?${query}`} className="btn-secondary">
              Download CSV
            </a>
          )}
        </div>
        {r.rows.length === 0 ? (
          <p className="mt-3 text-sm text-gray-600">Nothing matches. Try other dates or fewer filters.</p>
        ) : (
          <div className="relative mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-gray-300 text-xs text-gray-600">
                <tr>
                  {columns.map((c) => (
                    <th key={c.key} className={`py-2 pr-4 font-medium whitespace-nowrap ${right(c)}`}>
                      {c.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {r.rows.slice((page - 1) * PER, page * PER).map((row) => (
                  <tr key={row.key}>
                    {columns.map((c, i) => {
                      const text = show(c, row.cells[c.key]);
                      return (
                        <td key={c.key} className={`max-w-64 py-2 pr-4 align-top ${c.kind ? "whitespace-nowrap" : "min-w-28 break-words"} ${right(c)}`}>
                          {i === 0 ? (
                            <Link href={row.href} className="font-medium text-brand hover:underline">
                              {text || "Open"}
                            </Link>
                          ) : (
                            text
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <nav aria-label="Pages" className="mt-3 flex items-center gap-4 text-sm">
            {page > 1 && <Link href={at(page - 1)} className="text-brand underline">Previous</Link>}
            <span>
              Page {page} of {pages}
            </span>
            {page < pages && <Link href={at(page + 1)} className="text-brand underline">Next</Link>}
          </nav>
        )}
      </section>
    </>
  );
}
