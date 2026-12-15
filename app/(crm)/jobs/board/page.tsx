import type { Metadata } from "next";
import Link from "next/link";
import { labelClass } from "@/lib/job-label-colors";
import { redirect } from "next/navigation";
import { JobFilterBar } from "@/components/jobs/job-filter-bar";
import { companyScope } from "@/lib/company-scope";
import { easternYmd } from "@/lib/services/dispatch";
import { formatYmd, initials, timeAgo } from "@/lib/format";
import * as I from "@/components/ui/icons";
import { eventColorHex } from "@/lib/appointment-types";
import { JOB_COLUMNS, MAIN_COLUMNS, type JobColumn } from "@/lib/job-stages";
import { matchesJob } from "@/lib/jobs-list";
import { formatCents } from "@/lib/money";
import { dealOwners, jobsOnOpenDeals } from "@/lib/services/deals";
import { listCrews, projectManagers } from "@/lib/services/crews";
import { listJobLabels } from "@/lib/services/job-extras";
import { contactSources } from "@/lib/services/customers";
import { remodelBoard } from "@/lib/services/remodel-jobs";
import { jobFiltersFrom, listSavedViews } from "@/lib/services/sales-list";
import { CardMenu } from "./card-menu";
import { MoveJob } from "./move-job";

export const metadata: Metadata = { title: "Jobs pipeline" };

/** Bulldog Jobs Pipeline (DripJobs layout): filters, then every job as a card in its stage column. */
export default async function JobsBoardPage({ searchParams }: PageProps<"/jobs/board">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/jobs");
  const sp = await searchParams;
  const today = easternYmd(new Date());
  const [presets, jobs, onDeals, crews, pms, labels, sources, salespeople] = await Promise.all([
    listSavedViews(user, current.id, "job_filters"),
    remodelBoard(user, current.id, today),
    jobsOnOpenDeals(current.id),
    listCrews(user, current.id),
    projectManagers(user, current.id),
    listJobLabels(user, current.id),
    contactSources(user, current.id),
    dealOwners(user, current.id),
  ]);
  const { filters, preset } = jobFiltersFrom(sp, presets);
  const f = { ...filters, archived: false };
  // Estimates on an open deal live on the Sales pipeline until the deal is won; paid-off completed jobs leave the board.
  const onBoard = jobs.filter((j) => j.column && (j.column !== "complete" || j.balanceCents > 0) && !onDeals.has(j.id) && matchesJob(f, j, today));
  const columns = JOB_COLUMNS.filter((c) => MAIN_COLUMNS.includes(c.key) || onBoard.some((j) => j.column === c.key));
  const total = onBoard.reduce((s, j) => s + j.totalCents, 0);

  return (
    <div className="flex min-h-0 flex-1 flex-col px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Jobs pipeline</h1>
          <p className="mt-0.5 text-sm text-gray-600">
            Total jobs: <span className="font-semibold text-gray-900">{onBoard.length}</span>
            <span className="mx-2 text-gray-300">|</span>
            Total value: <span className="font-semibold text-gray-900">{formatCents(total)}</span>
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/jobs" className="btn-secondary">
            Jobs list
          </Link>
          <Link href="/jobs/new" className="btn-primary">
            New job
          </Link>
        </div>
      </div>

      <JobFilterBar path="/jobs/board" companyId={current.id} f={f} preset={preset} presets={presets} salespeople={salespeople} pms={pms} crews={crews} labels={labels} sources={sources} />
      <p className="mt-1 text-xs text-gray-500">Completed jobs stay here until they&apos;re paid in full.</p>

      <div className="mt-4 flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2">
        {columns.map((col) => {
          const cards = onBoard.filter((j) => j.column === col.key);
          return (
            <section key={col.key} aria-label={col.label} data-column={col.key} className="flex w-80 shrink-0 flex-col">
              <h2 className={`flex items-center gap-2 border px-4 py-3 font-semibold text-gray-900 ${col.head}`}>
                {col.label}
                <span className="border border-gray-200 bg-white px-2 text-sm">{cards.length}</span>
              </h2>
              <div className="mt-3 flex flex-1 flex-col gap-3 border border-gray-200 bg-gray-100/60 p-3">
                {cards.length === 0 && <p className="py-10 text-center text-sm text-gray-500">No jobs</p>}
                {cards.map((j) => (
                  <article key={j.id} aria-label={j.title} className="border border-gray-200 bg-white p-4">
                    <div className="flex items-start justify-between gap-2">
                      <Link href={`/jobs/${j.id}`} className="font-semibold text-gray-900 hover:text-brand hover:underline">
                        {j.title}
                      </Link>
                      <CardMenu
                        job={{ id: j.id, title: j.title, pmId: j.projectManager?.id ?? "", crewId: j.crew?.id ?? "", labelIds: j.labels.map((l) => l.id), invoice: j.invoice && { id: j.invoice.id, number: j.invoice.number } }}
                        pms={pms.map(({ id, name }) => ({ id, name }))}
                        crews={crews.map(({ id, name }) => ({ id, name }))}
                        labels={labels.map(({ id, name, color }) => ({ id, name, color }))}
                      />
                    </div>
                    <p className="flex justify-between gap-2 text-xs text-gray-500">
                      <span>{[j.source, j.number].filter(Boolean).join(", ")}</span>
                      <span className="shrink-0">Updated {timeAgo(j.updatedAt)}</span>
                    </p>
                    {j.labels.length > 0 && (
                      <span className="mt-1 flex flex-wrap gap-1">
                        {j.labels.map((l) => (
                          <span key={l.id} className={`px-2 py-0.5 text-[11px] font-semibold ring-1 ${labelClass(l.color)}`}>
                            {l.name}
                          </span>
                        ))}
                      </span>
                    )}
                    <div className="mt-3 bg-gray-50 px-3 py-2.5">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-lg font-semibold tabular-nums">{formatCents(j.balanceCents, { cents: true })}</span>
                        {j.totalCents > 0 && <span className="text-xs text-gray-500">of {formatCents(j.totalCents, { cents: true })}</span>}
                      </div>
                      <div className="flex items-baseline justify-between gap-2">
                        <p className="text-xs text-gray-600">{j.totalCents === 0 ? "No contract price yet" : j.balanceCents === 0 ? "Paid in full" : j.paidCents > 0 ? "Partially paid" : "Balance"}</p>
                        {j.invoice && (
                          <Link href={`/invoices/${j.invoice.id}`} className="text-xs font-medium text-brand underline">
                            Invoice {j.invoice.number}
                          </Link>
                        )}
                      </div>
                    </div>
                    <p className="mt-3 flex items-center gap-2 text-sm text-gray-700">
                      <I.CalendarIcon className="size-4 text-gray-400" />
                      {j.startDate ? `${formatYmd(j.startDate)}${j.endDate ? ` – ${formatYmd(j.endDate)}` : ""}` : <span className="text-brand">Pending schedule</span>}
                    </p>
                    {j.street && (
                      <p className="mt-1 flex items-center gap-2 text-sm text-gray-700">
                        <I.MapPinIcon className="size-4 text-gray-400" /> {j.street}
                      </p>
                    )}
                    {j.itemsToCome > 0 && (
                      <p className="mt-1 flex items-center gap-2 text-sm text-gray-700">
                        <I.CartIcon className="size-4 text-gray-400" /> {j.itemsToCome} item{j.itemsToCome === 1 ? "" : "s"} not here yet
                      </p>
                    )}
                    <div className="mt-1 flex items-center justify-between gap-2 text-sm text-gray-700">
                      <span className="flex min-w-0 items-center gap-2">
                        <I.UsersIcon className="size-4 shrink-0 text-gray-400" />
                        {j.crew ? (
                          <span className="truncate border-l-4 pl-1.5" style={{ borderLeftColor: eventColorHex(j.crew.color) }}>
                            {j.crew.name}
                          </span>
                        ) : (
                          <span className="text-gray-500">No crew assigned</span>
                        )}
                      </span>
                      <Link href={`/jobs/${j.id}/work-order`} className="shrink-0 border border-gray-300 px-2 py-0.5 text-xs hover:bg-gray-50">
                        Work order
                      </Link>
                    </div>
                    {j.projectManager && <p className="mt-1 text-xs text-gray-600">Project manager: {j.projectManager.name}</p>}
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-gray-100 pt-3 text-sm">
                      {j.customer ? (
                        <Link href={`/customers/${j.customer.id}`} className="flex min-w-0 items-center gap-2 text-gray-700 hover:underline">
                          <span aria-hidden className="text-[11px] font-bold text-brand">
                            {initials(j.customer.name)}
                          </span>
                          <span className="truncate">{j.customer.name}</span>
                        </Link>
                      ) : (
                        <span />
                      )}
                      <MoveJob jobId={j.id} title={j.title} column={j.column as JobColumn} />
                    </div>
                  </article>
                ))}
              </div>
              <p className="mt-2 flex justify-between px-1 text-sm text-gray-600">
                <span>Total revenue:</span>
                <span className="font-medium tabular-nums">{formatCents(cards.reduce((s, j) => s + j.totalCents, 0))}</span>
              </p>
            </section>
          );
        })}
      </div>
    </div>
  );
}
