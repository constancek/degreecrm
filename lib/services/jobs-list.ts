// Bulldog's Jobs List (DripJobs "Jobs List"): every job as a table row with the pipeline's filters, sorting, paging, CSV
// export, archive and re-open. Saved views and presets live in sales-list.ts. Nothing here messages anyone.

import { db } from "@/lib/db";
import { INVOICE_STATE_LABEL } from "@/lib/invoice-labels";
import { JOB_STATUS_LABEL } from "@/lib/job-labels";
import { JOB_COLUMNS } from "@/lib/job-stages";
import { JOB_LIST_COLUMN_LABEL, isJobListColumn, jobStageLabel, matchesJob, type JobFilters, type JobListColumn } from "@/lib/jobs-list";
import { formatPhone } from "@/lib/phone";
import { ValidationError, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { requireCompany } from "./companies";
import { jobsOnOpenDeals } from "./deals";
import { easternYmd } from "./dispatch";
import { remodelBoard } from "./remodel-jobs";

export type JobRow = Awaited<ReturnType<typeof remodelBoard>>[number];

async function rows(actor: Actor, companyId: string, f: JobFilters): Promise<JobRow[]> {
  const today = easternYmd(new Date());
  const [jobs, onDeals] = await Promise.all([remodelBoard(actor, companyId, today, { everything: true }), jobsOnOpenDeals(companyId)]);
  // An open deal's estimate belongs to the Sales List; it shows here only when asked for.
  const estimates = f.stage === "estimating" || !!f.q;
  return jobs.filter((j) => (estimates || !onDeals.has(j.id)) && matchesJob(f, j, today));
}

const stageOrder = (r: JobRow) => (r.column ? JOB_COLUMNS.findIndex((c) => c.key === r.column) : 99);
const sortKey: Record<JobListColumn, (r: JobRow) => string | number> = {
  status: (r) => JOB_STATUS_LABEL[r.status],
  label: (r) => r.labels.map((l) => l.name).join(),
  job: (r) => r.title.toLowerCase(),
  address: (r) => r.address.toLowerCase(),
  business: (r) => r.business?.name.toLowerCase() ?? "",
  customer: (r) => r.customer?.name.toLowerCase() ?? "",
  email: (r) => r.customer?.email ?? "",
  phone: (r) => r.customer?.phone ?? "",
  salesperson: (r) => r.salesperson.toLowerCase(),
  pm: (r) => r.projectManager?.name?.toLowerCase() ?? "",
  crew: (r) => r.crew?.name.toLowerCase() ?? "",
  proposal: (r) => r.proposal?.number ?? "",
  invoice: (r) => r.invoice?.number ?? "",
  invoice_status: (r) => (r.invoice ? INVOICE_STATE_LABEL[r.invoice.state] : ""),
  amount: (r) => r.totalCents,
  paid: (r) => r.paidCents,
  balance: (r) => r.balanceCents,
  stage: stageOrder,
  stage_date: (r) => r.stageAt?.getTime() ?? 0,
  signed: (r) => r.proposal?.acceptedAt?.getTime() ?? 0,
  scheduled: (r) => r.startDate ?? "",
  started: (r) => r.startedAt?.getTime() ?? 0,
  completed: (r) => r.completedAt?.getTime() ?? 0,
  source: (r) => r.source.toLowerCase(),
  changed: (r) => r.updatedAt.getTime(),
  on_order: (r) => r.onOrderCents,
  to_come: (r) => r.itemsToCome,
};

/** One page of the list, sorted, with the totals of everything that matches. `per` 0 = all. */
export async function jobsList(actor: Actor, companyId: string, f: JobFilters, opts: { sort?: string; dir?: string; page?: number; per?: number } = {}) {
  const all = await rows(actor, companyId, f);
  if (isJobListColumn(opts.sort ?? "")) {
    const key = sortKey[opts.sort as JobListColumn];
    const sign = opts.dir === "desc" ? -1 : 1;
    all.sort((a, b) => {
      const x = key(a);
      const y = key(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sign;
    });
  }
  const per = opts.per ?? 25;
  const pages = per ? Math.max(1, Math.ceil(all.length / per)) : 1;
  const page = Math.min(Math.max(1, opts.page ?? 1), pages);
  return { rows: per ? all.slice((page - 1) * per, page * per) : all, total: all.length, totalCents: all.reduce((s, r) => s + r.totalCents, 0), page, pages };
}

/** CSV of the matching jobs (or the ticked ones), with the columns on screen. Dates are YYYY-MM-DD. */
export async function jobsExportRows(actor: Actor, companyId: string, f: JobFilters, columns: JobListColumn[], ids: string[] = []) {
  const list = ids.length ? (await remodelBoard(actor, companyId, easternYmd(new Date()), { everything: true })).filter((j) => ids.includes(j.id)) : await rows(actor, companyId, f);
  const money = (c: number) => (c / 100).toFixed(2);
  const day = (d: Date | null | undefined) => (d ? easternYmd(d) : "");
  const cell: Record<JobListColumn, (r: JobRow) => string> = {
    status: (r) => (r.archived ? "Archived" : JOB_STATUS_LABEL[r.status]),
    label: (r) => r.labels.map((l) => l.name).join("; "),
    job: (r) => [r.number, r.title].filter(Boolean).join(" "),
    address: (r) => r.address,
    business: (r) => r.business?.name ?? "",
    customer: (r) => r.customer?.name ?? "",
    email: (r) => r.customer?.email ?? "",
    phone: (r) => (r.customer?.phone ? formatPhone(r.customer.phone) : ""),
    salesperson: (r) => r.salesperson,
    pm: (r) => r.projectManager?.name ?? "",
    crew: (r) => r.crew?.name ?? "",
    proposal: (r) => r.proposal?.number ?? "",
    invoice: (r) => r.invoice?.number ?? "",
    invoice_status: (r) => (r.invoice ? INVOICE_STATE_LABEL[r.invoice.state] : ""),
    amount: (r) => money(r.totalCents),
    paid: (r) => money(r.paidCents),
    balance: (r) => money(r.balanceCents),
    stage: (r) => jobStageLabel(r.column),
    stage_date: (r) => day(r.stageAt),
    signed: (r) => day(r.proposal?.acceptedAt),
    scheduled: (r) => [r.startDate, r.endDate].filter(Boolean).join(" to "),
    started: (r) => day(r.startedAt),
    completed: (r) => day(r.completedAt),
    source: (r) => r.source,
    changed: (r) => day(r.updatedAt),
    on_order: (r) => money(r.onOrderCents),
    to_come: (r) => String(r.itemsToCome),
  };
  return [columns.map((c) => JOB_LIST_COLUMN_LABEL[c]), ...list.map((r) => columns.map((c) => cell[c](r)))];
}

/** Archive (off the board and the list) or re-open. The job, its invoices and its history don't change. */
export async function setJobsArchived(actor: Actor, companyId: string, ids: string[], archived: boolean) {
  requireCompany(actor, companyId);
  const found = await db.job.findMany({ where: { companyId, leadId: null, id: { in: ids }, archivedAt: archived ? null : { not: null } }, select: { id: true } });
  if (!found.length) throw new ValidationError("Pick at least one job");
  await db.$transaction(async (tx) => {
    await tx.job.updateMany({ where: { id: { in: found.map((j) => j.id) } }, data: { archivedAt: archived ? new Date() : null } });
    for (const j of found) await recordActivity(tx, actor, { type: "job_edited", jobId: j.id, body: archived ? "Job archived" : "Job re-opened" });
  });
  return found.length;
}
