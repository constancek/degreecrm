import Link from "next/link";
import { JobFilterBar } from "@/components/jobs/job-filter-bar";
import { RowLabels, type RowLabel } from "@/components/jobs/row-labels";
import { LabelChips } from "@/components/ops/label-picker";
import { AutoSubmitSelect } from "@/components/sales/auto-submit";
import { ColumnsManager } from "@/components/sales/columns-manager";
import { ActionButton } from "@/components/ui/action-button";
import { Badge } from "@/components/ui/badge";
import { SelectAll } from "@/components/ui/select-all";
import { eventColorHex } from "@/lib/appointment-types";
import { formatYmd } from "@/lib/format";
import { INVOICE_STATE_LABEL } from "@/lib/invoice-labels";
import { JOB_STATUS_LABEL, JOB_STATUS_TONE } from "@/lib/job-labels";
import { JOB_LIST_COLUMNS, JOB_LIST_COLUMN_LABEL, JOB_VIEWS, MONEY_COLUMNS, isJobListColumn, jobFiltersQuery, jobStageLabel, pickJobColumns, type JobListColumn } from "@/lib/jobs-list";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { listCrews, projectManagers } from "@/lib/services/crews";
import { contactSources } from "@/lib/services/customers";
import { dealOwners } from "@/lib/services/deals";
import { easternYmd } from "@/lib/services/dispatch";
import { listJobLabels } from "@/lib/services/job-extras";
import { jobsList, type JobRow } from "@/lib/services/jobs-list";
import { jobFiltersFrom, listSavedViews } from "@/lib/services/sales-list";
import type { StaffActor } from "@/lib/session";
import { bulkArchiveJobsAction, reopenJobAction } from "../sales-list-actions";

const PER = [10, 15, 25, 35, 50, 100];
const one = (v: string | string[] | undefined) => String((Array.isArray(v) ? v[0] : v) ?? "");
const day = (d: Date | null | undefined) => (d ? formatYmd(easternYmd(d)) : "");

function cell(c: JobListColumn, r: JobRow, labels: RowLabel[]): React.ReactNode {
  const money = (cents: number) => <span className="tabular-nums">{formatCents(cents, { cents: true })}</span>;
  switch (c) {
    case "status":
      return r.archived ? <Badge label="Archived" tone="bg-gray-200 text-gray-700" /> : <Badge label={JOB_STATUS_LABEL[r.status]} tone={JOB_STATUS_TONE[r.status]} />;
    case "label":
      return (
        <>
          <LabelChips labels={r.labels} />
          <RowLabels jobId={r.id} title={r.title} all={labels} on={r.labels.map((l) => l.id)} />
        </>
      );
    case "job":
      return (
        <>
          <Link href={`/jobs/${r.id}`} className="font-medium text-brand hover:underline">
            {r.title}
          </Link>
          <span className="block text-xs text-gray-500">{r.number}</span>
        </>
      );
    case "address":
      return r.address;
    case "business":
      return r.business ? (
        <Link href={`/businesses/${r.business.id}`} className="hover:underline">
          {r.business.name}
        </Link>
      ) : (
        <span className="text-gray-500">No business</span>
      );
    case "customer":
      return (
        r.customer && (
          <Link href={`/customers/${r.customer.id}`} className="text-brand hover:underline">
            {r.customer.name}
          </Link>
        )
      );
    case "email":
      return r.customer?.email;
    case "phone":
      return r.customer?.phone ? formatPhone(r.customer.phone) : "";
    case "salesperson":
      return r.salesperson;
    case "pm":
      return r.projectManager?.name;
    case "crew":
      return (
        r.crew && (
          <span className="border-l-4 pl-1.5" style={{ borderLeftColor: eventColorHex(r.crew.color) }}>
            {r.crew.name}
          </span>
        )
      );
    case "proposal":
      return (
        r.proposal && (
          <Link href={`/quotes/${r.proposal.id}`} className="text-brand hover:underline">
            {r.proposal.number}
          </Link>
        )
      );
    case "invoice":
      return (
        r.invoice && (
          <Link href={`/invoices/${r.invoice.id}`} className="text-brand hover:underline">
            {r.invoice.number}
          </Link>
        )
      );
    case "invoice_status":
      return r.invoice && INVOICE_STATE_LABEL[r.invoice.state];
    case "amount":
      return money(r.totalCents);
    case "paid":
      return money(r.paidCents);
    case "balance":
      return money(r.balanceCents);
    case "stage":
      return jobStageLabel(r.column);
    case "stage_date":
      return day(r.stageAt);
    case "signed":
      return day(r.proposal?.acceptedAt);
    case "scheduled":
      return r.startDate ? `${formatYmd(r.startDate)}${r.endDate && r.endDate !== r.startDate ? ` – ${formatYmd(r.endDate)}` : ""}` : "";
    case "started":
      return day(r.startedAt);
    case "completed":
      return day(r.completedAt);
    case "source":
      return r.source;
    case "changed":
      return day(r.updatedAt);
    case "on_order":
      return (
        <span className={r.overBudget ? "font-medium text-red-700" : ""}>
          {money(r.onOrderCents)}
          {r.materialsBudgetCents > 0 && <span className="block text-xs font-normal text-gray-500">of {formatCents(r.materialsBudgetCents)} budget</span>}
        </span>
      );
    case "to_come":
      return r.itemsToCome || "";
  }
}

/** Bulldog's Jobs List (DripJobs "Jobs List"): every job as a row, with the board's filters, columns you pick, sorting and bulk actions. */
export async function RemodelJobs({ user, companyId, sp }: { user: StaffActor; companyId: string; sp: Record<string, string | string[] | undefined> }) {
  const [presets, views, salespeople, pms, crews, labels, sources] = await Promise.all([
    listSavedViews(user, companyId, "job_filters"),
    listSavedViews(user, companyId, "job_columns"),
    dealOwners(user, companyId),
    projectManagers(user, companyId),
    listCrews(user, companyId),
    listJobLabels(user, companyId),
    contactSources(user, companyId),
  ]);
  const rowLabels = labels.map(({ id, name, color }) => ({ id, name, color }));
  const { filters: f, preset } = jobFiltersFrom(sp, presets);
  // Columns: `cols` (Apply) wins, then the chosen view (built-in or saved), then Default.
  const viewId = one(sp.view) || "default";
  const saved = views.find((v) => v.id === viewId);
  const builtin = JOB_VIEWS.find((b) => b.id === viewId);
  const columns = pickJobColumns(one(sp.cols) || undefined, saved ? pickJobColumns(((saved.data.columns as string[]) ?? []).join(",")) : builtin?.columns);
  const sort = isJobListColumn(one(sp.sort)) ? one(sp.sort) : "";
  const dir = one(sp.dir) === "desc" ? "desc" : "asc";
  const perRaw = one(sp.per);
  const per = perRaw === "all" ? 0 : PER.includes(Number(perRaw)) ? Number(perRaw) : 25;
  const list = await jobsList(user, companyId, f, { sort, dir, page: Number(one(sp.page)) || 1, per });

  // The address without one part, to build links that change only that part.
  const state: Record<string, string> = { ...(preset ? { preset } : Object.fromEntries(new URLSearchParams(jobFiltersQuery(f)))), view: one(sp.view), cols: one(sp.cols), sort, dir: sort ? dir : "", per: perRaw };
  const qs = (over: Record<string, string>) => new URLSearchParams(Object.entries({ ...state, ...over }).filter(([, v]) => v)).toString();
  const here = `/jobs?${qs({ page: String(list.page) })}`;
  const allViews = [...JOB_VIEWS.map((b) => ({ id: b.id, name: b.name, builtin: true })), ...views.map((v) => ({ id: v.id, name: v.name, builtin: false }))];

  return (
    <div className="w-full px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Jobs</h1>
          <p className="mt-0.5 text-sm text-gray-600">
            Total jobs: <span className="font-semibold text-gray-900">{list.total}</span>
            <span className="mx-2 text-gray-300">|</span>
            Total value: <span className="font-semibold text-gray-900">{formatCents(list.totalCents, { cents: true })}</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/jobs/checklists" className="btn-secondary">
            Templates and checklists
          </Link>
          <Link href="/jobs/board" className="btn-secondary">
            Pipeline board
          </Link>
          <Link href="/jobs/new" className="btn-primary">
            New job
          </Link>
        </div>
      </div>
      {sp.error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {one(sp.error)}
        </p>
      )}
      <JobFilterBar path="/jobs" companyId={companyId} f={f} preset={preset} presets={presets} salespeople={salespeople} pms={pms} crews={crews} labels={labels} sources={sources} keep={{ view: state.view!, cols: state.cols!, sort, dir: state.dir!, per: perRaw }} />

      <div className="mt-4 mb-2 flex flex-wrap items-center gap-2">
        <details className="relative">
          <summary className="btn-secondary cursor-pointer list-none">Bulk actions</summary>
          <div className="absolute z-10 mt-1 grid min-w-48 gap-1 border bg-white p-2 shadow">
            <button form="jobs-list" formAction="/jobs/export" formMethod="get" className="btn-secondary text-left">
              Export selected
            </button>
            <button form="jobs-list" className="btn-secondary text-left">
              Archive selected
            </button>
          </div>
        </details>
        <a href={`/jobs/export?${qs({ cols: columns.join(",") })}`} className="btn-secondary">
          Export CSV
        </a>
        <span className="ml-auto">
          <ColumnsManager key={`${viewId}:${columns.join()}`} list="jobs" all={JOB_LIST_COLUMNS} companyId={companyId} base={qs({})} columns={columns} views={allViews} view={saved || builtin ? viewId : "default"} back={here} />
        </span>
      </div>
      <form id="jobs-list" action={bulkArchiveJobsAction.bind(null, companyId)} aria-label="Jobs">
        <input type="hidden" name="back" value={here} />
        <input type="hidden" name="cols" value={columns.join(",")} />
        {list.total === 0 ? (
          <p className="border border-gray-200 p-6 text-sm text-gray-600">{jobFiltersQuery(f) ? "No jobs match." : "No jobs yet. Add one to start its purchase orders."}</p>
        ) : (
          <div className="relative overflow-x-auto border border-gray-200">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-[11px] font-semibold text-gray-600">
                <tr>
                  <th className="w-8 px-3 py-3">
                    <SelectAll label="Select all jobs" />
                  </th>
                  {columns.map((c) => {
                    const on = sort === c;
                    return (
                      <th key={c} className={`px-3 py-3 whitespace-nowrap ${MONEY_COLUMNS.includes(c) ? "text-right" : ""}`} aria-sort={on ? (dir === "asc" ? "ascending" : "descending") : undefined}>
                        <Link href={`/jobs?${qs({ sort: c, dir: on && dir === "asc" ? "desc" : "asc" })}`} className="hover:underline">
                          {JOB_LIST_COLUMN_LABEL[c]}
                          {on ? (dir === "asc" ? " ▲" : " ▼") : ""}
                        </Link>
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
                      <td key={c} className={`px-3 py-2.5 ${MONEY_COLUMNS.includes(c) ? "text-right" : ""} ${c === "address" || c === "job" ? "min-w-44" : "whitespace-nowrap"}`}>
                        {cell(c, r, rowLabels)}
                      </td>
                    ))}
                    <td className="px-3 py-2.5">
                      {r.archived && (
                        <ActionButton className="text-xs text-brand underline" action={reopenJobAction.bind(null, companyId, r.id)}>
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
        <form action="/jobs" className="flex items-center gap-2">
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
              <Link href={`/jobs?${qs({ page: String(list.page - 1) })}`} className="btn-secondary py-1">
                Previous
              </Link>
            )}
            <span>
              Page {list.page} of {list.pages}
            </span>
            {list.page < list.pages && (
              <Link href={`/jobs?${qs({ page: String(list.page + 1) })}`} className="btn-secondary py-1">
                Next
              </Link>
            )}
          </nav>
        )}
      </div>
    </div>
  );
}
