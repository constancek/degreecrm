import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { LabelChips } from "@/components/ops/label-picker";
import { ColumnsManager } from "@/components/sales/columns-manager";
import { AutoSubmitSelect } from "@/components/sales/auto-submit";
import { SalesFilterBar } from "@/components/sales/sales-filter-bar";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { SelectAll } from "@/components/ui/select-all";
import { companyScope } from "@/lib/company-scope";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { BUILTIN_VIEWS, SALES_COLUMNS, SALES_COLUMN_LABEL, filtersQuery, pickColumns, shortAge, type SalesColumn } from "@/lib/sales-list";
import { dealOwners } from "@/lib/services/deals";
import { listJobLabels } from "@/lib/services/job-extras";
import { listLeadSources } from "@/lib/services/lead-sources";
import { SORTS, dealSources, filtersFrom, listSavedViews, salesList, type SalesRow } from "@/lib/services/sales-list";
import { createDealAction } from "../../deal-actions";
import { bulkArchiveDealsAction, reopenDealAction } from "../../sales-list-actions";
import { NewDealFields } from "../deal-fields";

export const metadata: Metadata = { title: "Sales list" };

const PER = [10, 15, 25, 35, 50, 100] as const;
const one = (v: string | string[] | undefined) => String((Array.isArray(v) ? v[0] : v) ?? "");

/** DripJobs "Sales List": every deal as a row, with the pipeline's filters, columns you pick, sorting and bulk actions. */
export default async function SalesListPage({ searchParams }: PageProps<"/sales/list">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/pipeline");
  const sp = await searchParams;
  const [presets, views, owners, labels, sources, named] = await Promise.all([
    listSavedViews(user, current.id, "sales_filters"),
    listSavedViews(user, current.id, "sales_columns"),
    dealOwners(user, current.id),
    listJobLabels(user, current.id),
    dealSources(user, current.id),
    listLeadSources(user, current.id),
  ]);
  const { filters: f, preset } = filtersFrom(sp, presets);
  // Columns: `cols` (Apply) wins, then the chosen view (built-in or saved), then Default.
  const viewId = one(sp.view) || "default";
  const savedView = views.find((v) => v.id === viewId);
  const viewCols = savedView ? pickColumns(((savedView.data.columns as string[]) ?? []).join(",")) : (BUILTIN_VIEWS.find((b) => b.id === viewId)?.columns ?? BUILTIN_VIEWS[0]!.columns);
  const columns = pickColumns(one(sp.cols) || undefined, viewCols);
  const sort = (SORTS as readonly string[]).includes(one(sp.sort)) ? one(sp.sort) : "";
  const dir = one(sp.dir) === "desc" ? "desc" : "asc";
  const perRaw = one(sp.per);
  const per = perRaw === "all" ? 0 : PER.includes(Number(perRaw) as (typeof PER)[number]) ? Number(perRaw) : 25;
  const list = await salesList(user, current.id, f, { sort, dir, page: Number(one(sp.page)) || 1, per });

  // The address without one part, to build links that change only that part.
  const state: Record<string, string> = { ...(preset ? { preset } : Object.fromEntries(new URLSearchParams(filtersQuery(f)))), view: one(sp.view), cols: one(sp.cols), sort, dir: sort ? dir : "", per: perRaw };
  const qs = (over: Record<string, string>) => {
    const u = new URLSearchParams(Object.entries({ ...state, ...over }).filter(([, v]) => v));
    return u.toString();
  };
  const here = `/sales/list?${qs({ page: String(list.page) })}`;
  const keepForFilters = { view: state.view, cols: state.cols, sort: state.sort, dir: state.dir, per: state.per };
  const allViews = [...BUILTIN_VIEWS.map((b) => ({ id: b.id, name: b.name, builtin: true })), ...views.map((v) => ({ id: v.id, name: v.name, builtin: false }))];

  const cell = (c: SalesColumn, r: SalesRow) => {
    switch (c) {
      case "status":
        return (
          <span className={`rounded px-1.5 py-0.5 text-xs font-medium ${r.status === "Won" ? "bg-emerald-100 text-emerald-800" : r.status === "Archived" ? "bg-gray-200 text-gray-700" : r.status === "Scheduled" ? "bg-sky-100 text-sky-800" : "bg-amber-50 text-amber-900"}`}>{r.status}</span>
        );
      case "label":
        return <LabelChips labels={r.labels} />;
      case "customer":
        return (
          <Link href={`/customers/${r.customer.id}`} className="text-brand hover:underline">
            {r.customer.name}
          </Link>
        );
      case "business":
        return r.business ? (
          <Link href={`/businesses/${r.business.id}`} className="hover:underline">
            {r.business.name}
          </Link>
        ) : (
          <span className="text-gray-400">No business</span>
        );
      case "email":
        return r.customer.email || <span className="text-gray-400">No email</span>;
      case "phone":
        return r.customer.phone ? formatPhone(r.customer.phone) : "";
      case "source":
        return r.source;
      case "deal":
        return (
          <Link href={`/sales/${r.id}`} className="font-medium text-brand hover:underline">
            {r.title}
          </Link>
        );
      case "stage":
        return r.stage;
      case "amount":
        return <span className="tabular-nums">{formatCents(r.amountCents, { cents: true })}</span>;
      case "changed":
        return shortAge(r.updatedAt, new Date());
      case "age":
        return shortAge(r.createdAt, new Date());
      case "owner":
        return r.owner;
    }
  };

  return (
    <div className="w-full px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Sales List</h1>
          <p className="mt-0.5 text-sm text-gray-600">
            Total deals: <span className="font-semibold text-gray-900">{list.total}</span>
            <span className="mx-2 text-gray-300">|</span>
            Total value: <span className="font-semibold text-gray-900">{formatCents(list.totalCents, { cents: true })}</span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/sales" className="btn-secondary">
            Pipeline board
          </Link>
          <Link href="/quotes?new=1" className="btn-secondary">
            New Proposal
          </Link>
          <FormDialog button="New Lead" title="New lead" submit="Add lead" className="btn-primary" wide action={createDealAction.bind(null, current.id, undefined)}>
            <NewDealFields sources={named.map((s) => s.name)} />
          </FormDialog>
        </div>
      </div>
      {sp.error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {one(sp.error)}
        </p>
      )}
      <SalesFilterBar path="/sales/list" companyId={current.id} f={f} preset={preset} presets={presets} owners={owners} labels={labels} sources={sources} keep={keepForFilters} listOnly />

      <div className="mt-4 mb-2 flex flex-wrap items-center gap-2">
        <details className="relative">
          <summary className="btn-secondary cursor-pointer list-none">Bulk actions</summary>
          <div className="absolute z-10 mt-1 grid min-w-48 gap-1 border bg-white p-2 shadow">
            <button form="sales-deals" formAction="/sales/list/export" formMethod="get" className="btn-secondary text-left">
              Export selected
            </button>
            <button form="sales-deals" className="btn-secondary text-left">
              Archive selected
            </button>
          </div>
        </details>
        <a href={`/sales/list/export?${qs({ cols: columns.join(",") })}`} className="btn-secondary">
          Export CSV
        </a>
        <span className="ml-auto flex flex-wrap items-center gap-2">
          <ColumnsManager list="sales" all={SALES_COLUMNS} companyId={current.id} base={qs({})} columns={columns} views={allViews} view={savedView || BUILTIN_VIEWS.some((b) => b.id === viewId) ? viewId : "default"} back={here} />
        </span>
      </div>
      <form id="sales-deals" action={bulkArchiveDealsAction.bind(null, current.id)} aria-label="Deals">
        <input type="hidden" name="back" value={here} />
        <input type="hidden" name="cols" value={columns.join(",")} />
        {list.total === 0 ? (
          <p className="rounded-lg border border-gray-200 p-6 text-sm text-gray-600">No deals match.</p>
        ) : (
          <div className="relative overflow-x-auto rounded-lg border border-gray-200">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-[11px] font-semibold text-gray-600">
                <tr>
                  <th className="w-8 px-3 py-3">
                    <SelectAll label="Select all deals" />
                  </th>
                  {columns.map((c) => {
                    const sortable = c !== "label";
                    const on = sort === c;
                    return (
                      <th key={c} className="px-3 py-3 whitespace-nowrap" aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : undefined}>
                        {sortable ? (
                          <Link href={`/sales/list?${qs({ sort: c, dir: on && dir === "asc" ? "desc" : "asc", page: "" })}`} className="hover:underline">
                            {SALES_COLUMN_LABEL[c]}
                            {on ? (dir === "asc" ? " ▲" : " ▼") : ""}
                          </Link>
                        ) : (
                          SALES_COLUMN_LABEL[c]
                        )}
                      </th>
                    );
                  })}
                  <th className="px-3 py-3">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {list.rows.map((r) => (
                  <tr key={r.id} aria-label={r.title} className="align-top hover:bg-gray-50/70">
                    <td className="px-3 py-2.5">
                      <input type="checkbox" name="id" value={r.id} aria-label={`Select ${r.title}`} />
                    </td>
                    {columns.map((c) => (
                      <td key={c} className={`px-3 py-2.5 ${c === "email" ? "break-all" : ""} ${c === "amount" ? "text-right" : ""}`}>
                        {cell(c, r)}
                      </td>
                    ))}
                    <td className="px-3 py-2.5">
                      {r.status === "Archived" && (
                        <ActionButton className="text-xs text-brand underline" action={reopenDealAction.bind(null, current.id, r.id)}>
                          Re-open
                        </ActionButton>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </form>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
        <form action="/sales/list" className="flex items-center gap-2">
          {Object.entries(state)
            .filter(([k, v]) => v && k !== "per")
            .map(([k, v]) => (
              <input key={k} type="hidden" name={k} value={v} />
            ))}
          Show
          <AutoSubmitSelect key={perRaw} name="per" aria-label="Show entries" defaultValue={perRaw || "25"} className="input w-auto py-1">
            {PER.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
            <option value="all">All</option>
          </AutoSubmitSelect>
          entries
        </form>
        {list.pages > 1 && (
          <nav aria-label="Pages" className="flex items-center gap-2">
            {list.page > 1 && (
              <Link href={`/sales/list?${qs({ page: String(list.page - 1) })}`} className="btn-secondary py-1">
                Previous
              </Link>
            )}
            <span>
              Page {list.page} of {list.pages}
            </span>
            {list.page < list.pages && (
              <Link href={`/sales/list?${qs({ page: String(list.page + 1) })}`} className="btn-secondary py-1">
                Next
              </Link>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}
