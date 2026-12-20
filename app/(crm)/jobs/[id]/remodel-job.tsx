import Link from "next/link";
import { RecordPhotos } from "@/app/(crm)/photos/record-photos";
import { DripPanel } from "@/app/(crm)/drips/drip-panel";
import { CustomFieldsCard } from "@/components/records/custom-fields-card";
import { recordFields } from "@/lib/services/custom-fields";
import { notFound } from "next/navigation";
import { JobCostCard } from "@/components/ops/job-costs";
import { BooksCostCard } from "@/components/ops/books-costs";
import { kathyUrl } from "@/lib/integrations/kathy";
import { JobInvoices } from "@/components/ops/job-invoices";
import { JobPoList, MissingMaterials } from "@/components/ops/job-pos";
import { ChecklistCard, ExpenseCard, WorkCard } from "@/components/ops/job-work";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatYmd, timeAgo } from "@/lib/format";
import { leadSourceOf } from "@/lib/customer-source";
import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import { db } from "@/lib/db";
import * as I from "@/components/ui/icons";
import { MoveJob } from "../board/move-job";
import { JOB_COLUMNS, JOB_COLUMN_LABEL, jobColumn } from "@/lib/job-stages";
import { listCrews, projectManagers } from "@/lib/services/crews";
import { ActionButton } from "@/components/ui/action-button";
import { CHANGE_ORDER_STATUS_LABEL, CHANGE_ORDER_STATUS_TONE, QUOTE_STATUS_LABEL, QUOTE_STATUS_TONE } from "@/lib/quote-math";
import { quotesForJob } from "@/lib/services/quotes";
import { changeOrdersForJob } from "@/lib/services/change-orders";
import { JOB_EVENT_LABEL, jobEvents, scheduleCrew, scheduleUsers } from "@/lib/services/job-schedule";
import { FormDialog } from "@/components/ui/form-dialog";
import { JobUpload } from "./job-upload";
import { directUploads } from "@/lib/integrations/blob";
import { SendPanel as MessagePanel } from "@/components/messages/send-panel";
import { LabelPicker } from "@/components/ops/label-picker";
import { jobFiles, listJobLabels } from "@/lib/services/job-extras";
import { tasksFor } from "@/lib/services/tasks";
import { saveTaskAction } from "../../task-actions";
import { TaskFields, TaskList } from "../../tasks/task-list";
import { deleteJobFileAction, jobFileWorkOrderAction, setJobLabelAction } from "../../job-extras-actions";
import { listCompanyCalendars } from "@/lib/services/company-calendars";
import { appSettingsOf } from "@/lib/services/app-settings";
import { EventFields } from "../../schedule/event-fields";
import { deleteJobEventAction, saveJobEventAction } from "../../schedule-actions";
import { newJobQuoteAction } from "../../quote-actions";
import { setJobRepeatAction, setJobTeamAction, setWorkDatesAction } from "../../job-actions";
import { JOB_STATUS_LABEL, JOB_STATUS_TONE } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { NotFoundError } from "@/lib/services/actor";
import { contractSummary, listInvoices } from "@/lib/services/invoices";
import { listPurchaseOrders, summarizePos } from "@/lib/services/purchase-orders";
import { jobRepeat } from "@/lib/services/recurring-jobs";
import { jobFrequencyLabel } from "@/lib/job-repeat";
import { JobRepeatFields } from "./job-repeat";
import { getRemodelJob, jobActivity } from "@/lib/services/remodel-jobs";
import { easternYmd } from "@/lib/services/dispatch";
import { crewOptions, jobCosts, listChecklistTemplates, listTasks } from "@/lib/services/work";
import type { StaffActor } from "@/lib/session";
import { DeleteJobButton, EditJobButton, NewPoButton } from "../remodel-parts";
import { JobProgress, type ProgressStep } from "@/components/ops/job-progress";
import type { RemodelStatus } from "@/lib/job-labels";

const when = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
const ORDER: RemodelStatus[] = ["estimating", "scheduled", "in_progress", "completed"];
const NEXT_TEXT: Partial<Record<RemodelStatus, string>> = {
  scheduled: "The work has a date. Moves the job to Scheduled.",
  in_progress: "The crew has started. Moves the job to In progress.",
  completed: "The work is finished. Moves the job to Completed and counts it in the reports as finished today.",
};

/** Estimating → Scheduled → In progress → Completed → Invoiced → Paid, from the status, its history and the invoices. */
function remodelSteps(job: { id: string; status: string; totalCents: number }, log: { type: string; body: string | null; createdAt: Date }[], sums: { billedCents: number; owedCents: number; toBillCents: number }): ProgressStep[] {
  const level = job.status === "on_hold" ? 2 : ORDER.indexOf(job.status as RemodelStatus);
  const changedAt = (st: RemodelStatus) => log.find((a) => a.type === "job_status" && (a.body === `Status changed to ${JOB_STATUS_LABEL[st]}` || JOB_COLUMNS.some((c) => c.status === st && a.body === `Moved to ${c.label}`)))?.createdAt;
  const steps: ProgressStep[] = ORDER.map((st, i) => {
    const at = changedAt(st);
    const isNext = i === level + 1 && job.status !== "on_hold";
    return {
      key: st,
      label: JOB_STATUS_LABEL[st],
      done: i <= level,
      at: i <= level && at ? when(at) : undefined,
      note: st === "in_progress" && job.status === "on_hold" ? "On hold" : undefined,
      action: isNext ? { kind: "remodel", jobId: job.id, status: st, title: JOB_STATUS_LABEL[st], body: NEXT_TEXT[st] ?? "" } : undefined,
    };
  });
  const paid = job.totalCents > 0 && sums.billedCents > 0 && sums.owedCents === 0 && sums.toBillCents === 0;
  steps.push({ key: "invoiced", label: "Invoiced", done: sums.billedCents > 0, note: sums.billedCents > 0 && sums.toBillCents > 0 ? `${formatCents(sums.toBillCents)} left to bill` : undefined, action: { kind: "anchor", href: "?tab=invoices" } });
  steps.push({ key: "paid", label: "Paid", done: paid, note: sums.owedCents > 0 ? `Owed ${formatCents(sums.owedCents)}` : paid ? "Paid in full" : undefined, action: sums.owedCents > 0 ? { kind: "anchor", href: "?tab=invoices" } : undefined });
  return steps;
}

/** Bulldog: a remodel job with its materials and money. */
export type JobTab = "proposals" | "schedule" | "tasks" | "files" | "invoices" | "pos" | "checklist" | "crew" | "costs" | "notes";
const JOB_TABS: JobTab[] = ["proposals", "schedule", "tasks", "files", "invoices", "pos", "checklist", "crew", "costs", "notes"];
export const jobTab = (v: unknown): JobTab => (JOB_TABS.includes(v as JobTab) ? (v as JobTab) : "invoices");

export async function RemodelJob({ user, id, tab }: { user: StaffActor; id: string; tab: JobTab }) {
  const job = await getRemodelJob(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const [deal, pos, log, costs, crew, tasks, templates, invoices] = await Promise.all([
    db.deal.findUnique({ where: { jobId: id }, select: { id: true, title: true, stage: true } }),
    listPurchaseOrders(user, { companyId: job.companyId, jobId: id, filter: "all" }),
    jobActivity(id),
    jobCosts(user, id),
    crewOptions(user, job.companyId),
    listTasks(user, id),
    listChecklistTemplates(user, job.companyId),
    listInvoices(user, { companyId: job.companyId, jobId: id, filter: "all" }),
  ]);
  const stage = jobColumn(job);
  const [repeat, crews, pms, team] = await Promise.all([
    jobRepeat(user, id),
    listCrews(user, job.companyId),
    projectManagers(user, job.companyId),
    db.job.findUniqueOrThrow({ where: { id }, select: { assignedTo: { select: { id: true, name: true } }, crew: { select: { id: true, name: true, color: true } }, deal: { select: { owner: { select: { name: true } } } }, customer: { select: { owner: { select: { name: true } } } } } }),
  ]);
  const salesperson = team.deal?.owner?.name ?? team.customer?.owner?.name ?? null;
  const [quotes, changeOrders, events, schedCrew, schedUsers, schedCalendars] = await Promise.all([
    quotesForJob(user, job.companyId, id),
    changeOrdersForJob(user, id),
    jobEvents(user, id),
    scheduleCrew(user, job.companyId),
    scheduleUsers(user, job.companyId),
    listCompanyCalendars(user, job.companyId),
  ]);
  const [allLabels, onJob, files, todos] = await Promise.all([listJobLabels(user, job.companyId), db.jobLabel.findMany({ where: { jobs: { some: { id } } }, select: { id: true } }), jobFiles(user, id), tasksFor(user, { jobId: id })]);
  const toldDate = tab === "schedule" && (await db.outboundMessage.count({ where: { recordId: id, kind: { in: ["job_scheduled", "job_rescheduled"] }, status: "sent" } })) > 0;
  const hasLabel = new Set(onJob.map((l) => l.id));
  const moreFields = await recordFields(user, "job", id).catch(() => []);
  const today = easternYmd(new Date());
  const { committedCents, paidCents, unpaidCents, openItems } = summarizePos(pos);
  const over = job.materialsBudgetCents > 0 && committedCents > job.materialsBudgetCents;
  const p = job.property;
  const address = p ? `${p.street}, ${p.city}, ${p.state} ${p.zip ?? ""}`.trim() : "";
  const c = job.customer;

  const sums = contractSummary(job.totalCents, invoices);
  const source = leadSourceOf(c.notes);
  const tasksDone = tasks.filter((t) => t.doneAt).length;
  const TABS: [JobTab, string, string][] = [
    ["proposals", `Proposals (${quotes.length + changeOrders.length})`, "bg-amber-50"],
    ["schedule", `Schedule (${events.length})`, "bg-indigo-50"],
    ["tasks", `Tasks (${todos.filter((t) => !t.doneAt).length})`, "bg-cyan-50"],
    ["files", `Attachments (${files.length})`, "bg-stone-100"],
    ["invoices", `Invoices / Payments (${invoices.length})`, "bg-orange-50"],
    ["pos", `Purchase orders (${pos.length})`, "bg-emerald-50"],
    ["checklist", `Checklist (${tasksDone}/${tasks.length})`, "bg-sky-50"],
    ["crew", `Crew work (${costs.work.length})`, "bg-violet-50"],
    ["costs", costs.fromBooks ? `Costs from Kathy (${costs.books.length})` : `Other costs (${costs.expenses.length})`, "bg-lime-50"],
    ["notes", `Notes (${log.length})`, "bg-rose-50"],
  ];

  return (
    <div className="grid w-full flex-1 lg:grid-cols-[340px_1fr]">
      <aside aria-label="Job details" className="space-y-5 border-gray-200 p-5 lg:border-r">
        <div>
          <nav aria-label="Breadcrumb" className="text-sm text-gray-500">
            <Link href="/jobs/board" className="text-brand hover:underline">
              Jobs
            </Link>
            {" › "}
            {job.number}
          </nav>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{job.title}</h1>
            <Badge label={JOB_STATUS_LABEL[job.status]} tone={JOB_STATUS_TONE[job.status]} />
          </div>
          <p className="mt-0.5 text-sm text-gray-500">
            <span className="code">{job.number}</span>, updated {timeAgo(job.updatedAt)}
          </p>
          {deal && (
            <p className="mt-1 text-sm">
              From the deal{" "}
              <Link href={`/sales/${deal.id}`} className="text-brand underline">
                {deal.title}
              </Link>{" "}
              <span className="text-gray-500">({DEAL_STAGE_LABEL[deal.stage]})</span>
            </p>
          )}
          <LabelPicker all={allLabels} on={hasLabel} toggle={(labelId, add) => setJobLabelAction.bind(null, job.id, labelId, add)} />
          <div className="mt-3 flex flex-wrap gap-2">
            <Link href={`/jobs/${job.id}/work-order`} className="btn-secondary">
              Work order
            </Link>
            <EditJobButton
              jobId={job.id}
              number={job.number ?? job.title}
              job={{
                title: job.title,
                status: job.status,
                customerName: c.name,
                customerPhone: formatPhone(c.phone),
                customerEmail: c.email ?? "",
                street: p?.street ?? "",
                city: p?.city ?? "Cincinnati",
                state: p?.state ?? "OH",
                zip: p?.zip ?? "",
                contractCents: job.totalCents,
                materialsBudgetCents: job.materialsBudgetCents,
                startDate: job.startDate ?? "",
                endDate: job.endDate ?? "",
                notes: job.notes,
              }}
            />
            <NewPoButton jobId={job.id} />
          </div>
        </div>

        <section aria-labelledby="contact-info">
          <h2 id="contact-info" className="text-sm font-semibold text-gray-900">
            Contact information
          </h2>
          <div className="mt-2 divide-y divide-gray-200 rounded-lg border border-gray-200 bg-gray-50/60 text-sm">
            <div className="space-y-1.5 p-3">
              <Link href={`/customers/${c.id}`} className="flex items-center gap-2 text-brand hover:underline">
                <I.UserIcon className="size-4 text-gray-400" /> {c.name}
              </Link>
              {source && <div className="pl-6 text-gray-600">{source}</div>}
            </div>
            {(c.email || c.phone) && (
              <div className="space-y-1.5 p-3">
                {c.email && (
                  <a href={`mailto:${c.email}`} className="flex items-center gap-2 break-all text-brand hover:underline">
                    <I.MailIcon className="size-4 shrink-0 text-gray-400" /> {c.email}
                  </a>
                )}
                {c.phone && (
                  <a href={`tel:${c.phone}`} className="flex items-center gap-2 text-brand hover:underline">
                    <I.Phone className="size-4 text-gray-400" /> {formatPhone(c.phone)}
                  </a>
                )}
              </div>
            )}
            {address && (
              <a
                href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`}
                target="_blank"
                rel="noreferrer"
                className="flex items-start gap-2 p-3 text-brand hover:underline"
              >
                <I.MapPinIcon className="mt-0.5 size-4 shrink-0 text-gray-400" /> {address}
              </a>
            )}
          </div>
          {c.doNotService && <p className="mt-2 text-sm font-medium text-red-700">This customer is marked do not service{c.doNotServiceReason && `: ${c.doNotServiceReason}`}</p>}
        </section>

        <section aria-labelledby="job-team" className="border-t border-gray-200 pt-4 text-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 id="job-team" className="font-semibold text-gray-900">
              Team
            </h2>
            {user.role !== "tech" && (
              <FormDialog button="Edit" title="Job team" className="btn-secondary px-2 py-0.5 text-xs" action={setJobTeamAction.bind(null, job.id)}>
                <label className="block">
                  <span className="label">Project manager</span>
                  <select name="projectManagerId" defaultValue={team.assignedTo?.id ?? ""} className="input mt-1 w-full">
                    <option value="">None</option>
                    {pms.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="label">Crew</span>
                  <select name="crewId" defaultValue={team.crew?.id ?? ""} className="input mt-1 w-full">
                    <option value="">No crew assigned</option>
                    {crews.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  {crews.length === 0 && <span className="mt-1 block text-xs text-gray-600">No crews yet: the owner adds them in Settings → Crews.</span>}
                </label>
              </FormDialog>
            )}
          </div>
          <dl className="mt-2 space-y-1">
            <Row label="Salesperson" value={salesperson ?? "None"} />
            <Row label="Project manager" value={team.assignedTo?.name ?? "None"} />
            <Row label="Crew" value={team.crew?.name ?? "No crew assigned"} />
          </dl>
        </section>

        <section aria-labelledby="job-repeat" className="border-t border-gray-200 pt-4 text-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 id="job-repeat" className="font-semibold text-gray-900">
              Repeat
            </h2>
            {user.role !== "tech" && job.status !== "cancelled" && (
              <FormDialog button="Edit" title="Repeat this job" className="btn-secondary px-2 py-0.5 text-xs" action={setJobRepeatAction.bind(null, job.id, !!repeat?.active)}>
                <JobRepeatFields
                  on={!!repeat?.active}
                  v={{ frequency: repeat?.frequency ?? "monthly", firstOn: repeat?.firstOn ?? job.startDate ?? "", endsOn: repeat?.endsOn ?? "", price: ((repeat?.priceCents ?? job.totalCents) / 100).toFixed(2), leadDays: repeat?.leadDays ?? 14 }}
                />
              </FormDialog>
            )}
          </div>
          <dl className="mt-2 space-y-1">
            <Row label="Type" value={repeat?.active ? `Recurring, ${jobFrequencyLabel(repeat.frequency).toLowerCase()}` : "One time"} />
            {repeat?.nextOn && <Row label="Next service" value={formatYmd(repeat.nextOn)} note={`Its job is made ${repeat.leadDays} days before`} />}
          </dl>
          {repeat && repeat.jobs.length > 1 && (
            <ul aria-label="Jobs in this series" className="mt-2 space-y-1">
              {repeat.jobs.map((j) => (
                <li key={j.id} className="flex justify-between gap-2">
                  {j.id === job.id ? <span className="font-medium">{j.number} (this job)</span> : <Link href={`/jobs/${j.id}`} className="text-brand hover:underline">{j.number}</Link>}
                  <span className="text-gray-600">{[j.startDate && formatYmd(j.startDate), JOB_STATUS_LABEL[j.status]].filter(Boolean).join(", ")}</span>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="job-info" className="border-t border-gray-200 pt-4 text-sm">
          <div className="flex items-center justify-between gap-2">
            <h2 id="job-info" className="font-semibold text-gray-900">
              Job info
            </h2>
            {user.role !== "tech" && (job.startedAt || job.completedAt) && (
              <FormDialog button="Edit work dates" title="Work dates" className="btn-secondary px-2 py-0.5 text-xs" action={setWorkDatesAction.bind(null, job.id)}>
                <label className="block">
                  <span className="label">Work started</span>
                  <input type="date" name="started" defaultValue={job.startedAt ? easternYmd(job.startedAt) : ""} max={easternYmd(new Date())} className="input mt-1 w-full" />
                </label>
                {job.status === "completed" && (
                  <label className="block">
                    <span className="label">Work completed</span>
                    <input type="date" name="completed" required defaultValue={job.completedAt ? easternYmd(job.completedAt) : ""} max={easternYmd(new Date())} className="input mt-1 w-full" />
                  </label>
                )}
              </FormDialog>
            )}
          </div>
          <dl className="mt-2 space-y-1">
            <Row label="Job start date" value={job.startDate ? formatYmd(job.startDate) : "Not set"} />
            <Row label="Job end date" value={job.endDate ? formatYmd(job.endDate) : "Not set"} />
            {job.startedAt && <Row label="Work started" value={formatYmd(easternYmd(job.startedAt))} />}
            {job.completedAt && <Row label="Work completed" value={formatYmd(easternYmd(job.completedAt))} />}
            <Row label="Contract price" value={job.totalCents ? formatCents(job.totalCents) : "Not set"} />
            <Row
              label="On purchase orders"
              value={formatCents(committedCents, { cents: true })}
              note={job.materialsBudgetCents ? `${over ? `${formatCents(committedCents - job.materialsBudgetCents)} over the ` : "of "}${formatCents(job.materialsBudgetCents)} budget` : "No budget set"}
              warn={over}
            />
            <Row label="Paid to vendors" value={formatCents(paidCents, { cents: true })} note={unpaidCents > 0 ? `${formatCents(unpaidCents, { cents: true })} unpaid` : undefined} />
            <Row label="Items not here yet" value={String(openItems.length)} />
          </dl>
        </section>

        <JobCostCard jobId={job.id} costs={costs} priceLabel="Contract price" budgetCents={job.materialsBudgetCents} />
        {user.role === "owner" && <DeleteJobButton jobId={job.id} name={job.title} poCount={pos.length} />}
        <CustomFieldsCard record="job" id={id} fields={moreFields} canEdit={user.role !== "tech"} />
        <DripPanel user={user} card={{ jobId: id }} />
        <RecordPhotos user={user} job={id} />
      </aside>

      <section aria-label="Job work" className="min-w-0 space-y-4 p-5">
        <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
          <div>
            <div className="text-sm text-gray-500">Current stage</div>
            <div className="mt-1 flex items-center gap-3">
              <span className="text-xl font-semibold text-gray-900">{stage ? JOB_COLUMN_LABEL[stage] : JOB_STATUS_LABEL[job.status]}</span>
              {job.archivedAt && <Badge label="Archived" tone="bg-gray-200 text-gray-700" />}
              {job.status !== "cancelled" && <MoveJob jobId={job.id} title={job.title} column={stage} />}
            </div>
          </div>
          <div className="text-sm text-gray-500 sm:ml-auto">Updated {timeAgo(job.updatedAt)}</div>
        </div>
        {job.status !== "cancelled" && <JobProgress steps={remodelSteps(job, log, sums)} />}

        <nav aria-label="Job sections" className="flex flex-wrap gap-2">
          {TABS.map(([key, label, tone]) => (
            <Link
              key={key}
              href={key === "invoices" ? `/jobs/${job.id}` : `/jobs/${job.id}?tab=${key}`}
              aria-current={tab === key ? "page" : undefined}
              className={`rounded-full border-2 px-4 py-1.5 text-sm whitespace-nowrap text-gray-800 ${tone} ${tab === key ? "border-brand font-semibold" : "border-transparent hover:border-gray-300"}`}
            >
              {label}
            </Link>
          ))}
        </nav>

        {tab === "proposals" && (
          <section aria-label="Proposals" className="card space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">Proposals</h2>
              <ActionButton className="btn-primary" action={newJobQuoteAction.bind(null, job.companyId, job.id)}>
                New proposal
              </ActionButton>
            </div>
            {quotes.length === 0 && <p className="text-sm text-gray-600">No proposals on this job yet.</p>}
            <ul className="divide-y divide-gray-100">
              {quotes.map((q) => (
                <li key={q.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <span>
                    <Link href={`/quotes/${q.id}`} className="font-medium text-brand hover:underline">
                      {q.number}, {q.displayName || job.title}
                    </Link>
                    <span className="ml-2">
                      <Badge label={q.expired ? "Expired" : QUOTE_STATUS_LABEL[q.status]} tone={QUOTE_STATUS_TONE[q.status]} />
                    </span>
                  </span>
                  <span className="font-semibold tabular-nums">{formatCents(q.acceptedTotalCents ?? q.totals.totalCents, { cents: true })}</span>
                </li>
              ))}
            </ul>
            {changeOrders.length > 0 && (
              <>
                <h3 className="pt-2 text-sm font-semibold text-gray-500">Change orders</h3>
                <ul className="divide-y divide-gray-100">
                  {changeOrders.map((x) => (
                    <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span>
                        <Link href={`/change-orders/${x.id}`} className="font-medium text-brand hover:underline">
                          {x.number}
                          {x.title ? ` · ${x.title}` : ""}
                        </Link>
                        <span className="ml-2">
                          <Badge label={CHANGE_ORDER_STATUS_LABEL[x.status]} tone={CHANGE_ORDER_STATUS_TONE[x.status]} />
                        </span>
                      </span>
                      <span className="font-semibold tabular-nums">{formatCents(x.acceptedTotalCents ?? x.totals.totalCents, { cents: true })}</span>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {quotes.some((q) => q.status === "accepted") && <p className="text-xs text-gray-500">To change an approved proposal, open it and press New Change Order.</p>}
          </section>
        )}
        {tab === "schedule" && (
          <section aria-label="Schedule" className="card space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Schedule</h2>
              <div className="flex gap-2">
                <Link href="/schedule" className="btn-secondary">
                  Job schedule
                </Link>
                <FormDialog button="+ Add to schedule" className="btn-primary" title="Add to the schedule" wide action={saveJobEventAction.bind(null, job.id, null)}>
                  <EventFields crew={schedCrew} users={schedUsers} calendars={schedCalendars} day={job.startDate ?? today} startTime={(await appSettingsOf(job.companyId)).jobStartTime} />
                </FormDialog>
              </div>
            </div>
            {events.length === 0 ? (
              <p className="text-sm text-gray-500">Nothing on the schedule yet. Add the crew days, inspections and deliveries for this job.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {events.map((e) => (
                  <li key={e.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                    <div className="text-sm">
                      <p className="font-semibold text-gray-900">
                        {formatYmd(e.startDate)}
                        {e.endDate !== e.startDate ? ` – ${formatYmd(e.endDate)}` : ""}
                        {e.startTime ? `, ${e.startTime}${e.endTime ? `–${e.endTime}` : ""}` : ""}
                      </p>
                      <p>
                        <Badge tone="bg-gray-100 text-gray-700" label={JOB_EVENT_LABEL[e.type]} /> {e.title}
                        {e.seriesId && <span className="text-xs text-gray-500"> (repeats)</span>}
                      </p>
                      {e.crew.length > 0 && <p className="text-gray-600">Crew: {e.crew.join(", ")}</p>}
                      {e.user && (
                        <p className="text-gray-600">
                          In charge: {e.user.name}
                          {e.syncState === "synced" ? ", in their Google Calendar" : e.syncState === "error" ? ", Google Calendar copy failed (retrying)" : ""}
                        </p>
                      )}
                      {e.calendar && <p className="text-gray-600">Calendar: {e.calendar.name}</p>}
                      {e.notes && <p className="whitespace-pre-line text-gray-600">{e.notes}</p>}
                    </div>
                    <div className="flex gap-2">
                      <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title="Change this day" wide action={saveJobEventAction.bind(null, job.id, e.id)}>
                        <EventFields v={{ type: e.type, title: e.title, startDate: e.startDate, endDate: e.endDate, startTime: e.startTime, endTime: e.endTime, crewIds: e.crewIds, userId: e.userId, notes: e.notes, calendarId: e.calendarId }} crew={schedCrew} users={schedUsers} calendars={schedCalendars} />
                      </FormDialog>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" label={`Remove ${JOB_EVENT_LABEL[e.type]} on ${e.startDate}`} ask="Take this off the schedule?" action={deleteJobEventAction.bind(null, job.id, e.id)}>
                        Remove
                      </ActionButton>
                      {e.seriesId && (
                        <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" label={`Remove ${JOB_EVENT_LABEL[e.type]} on ${e.startDate} and later repeats`} ask="Take this and every later repeat off the schedule?" action={deleteJobEventAction.bind(null, job.id, e.id, true)}>
                          Remove this and later
                        </ActionButton>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {tab === "schedule" && (
          <section aria-label="Tell the customer" className="card space-y-3 p-4">
            <h2 className="text-lg font-semibold">Tell the customer</h2>
            {job.startDate ? (
              <>
                <p className="text-sm text-gray-600">
                  The job starts {formatYmd(job.startDate)}. {toldDate ? "They already got a start date; if it changed, send the new one." : "Nothing is sent until you press Send."}
                </p>
                <MessagePanel actor={user} kind="job_scheduled" id={job.id} noun="start date" path={`/jobs/${job.id}`} canSend={!toldDate} />
                {toldDate && <MessagePanel actor={user} kind="job_rescheduled" id={job.id} noun="new start date" path={`/jobs/${job.id}`} />}
              </>
            ) : (
              <p className="text-sm text-gray-600">Set the job&apos;s start date first, or add a day to the schedule.</p>
            )}
          </section>
        )}
        {tab === "tasks" && (
          <section aria-label="Tasks" className="card space-y-2 p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Tasks</h2>
              <FormDialog button="+ Add task" className="btn-primary" title="New task" action={saveTaskAction.bind(null, job.companyId, null, { jobId: job.id })}>
                <TaskFields users={schedUsers} />
              </FormDialog>
            </div>
            <p className="text-xs text-gray-500">Office to-dos. The crew&apos;s site list is the Checklist.</p>
            <TaskList tasks={todos} users={schedUsers} today={today} about={false} empty="No tasks on this job." />
          </section>
        )}
        {tab === "files" && (
          <section aria-label="Attachments" className="card space-y-3 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">Attachments</h2>
              <JobUpload jobId={job.id} direct={directUploads()} />
            </div>
            {files.length === 0 ? (
              <p className="text-sm text-gray-500">No files yet. Before and after photos, permits, drawings and spec sheets go here.</p>
            ) : (
              <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {files.map((f) => (
                  <li key={f.id} className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                    <a href={`/jobs/${job.id}/files/${f.id}`} target="_blank" rel="noreferrer" className="block bg-gray-50">
                      {f.contentType.startsWith("image/") ? (
                        // eslint-disable-next-line @next/next/no-img-element -- private file served by our own route
                        <img src={`/jobs/${job.id}/files/${f.id}`} alt={f.name} loading="lazy" className="h-40 w-full object-cover" />
                      ) : (
                        <span className="flex h-40 items-center justify-center text-sm font-semibold text-gray-500">PDF</span>
                      )}
                    </a>
                    <div className="space-y-1.5 p-2 text-xs">
                      <p className="truncate font-medium text-gray-900" title={f.name}>
                        {f.name}
                      </p>
                      <p className="text-gray-500">
                        {formatDateTime(f.createdAt)}
                        {f.uploadedByName ? `, ${f.uploadedByName}` : ""}
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`${f.onWorkOrder ? "Take off" : "Put on"} the work order: ${f.name}`} action={jobFileWorkOrderAction.bind(null, job.id, f.id, !f.onWorkOrder)}>
                          {f.onWorkOrder ? "On work order ✓" : "Add to work order"}
                        </ActionButton>
                        <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" label={`Delete ${f.name}`} ask={`Delete ${f.name}?`} action={deleteJobFileAction.bind(null, job.id, f.id)}>
                          Delete
                        </ActionButton>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {tab === "invoices" && (
          <div id="invoices" className="scroll-mt-20">
            <JobInvoices jobId={job.id} invoices={invoices} sums={sums} />
          </div>
        )}
        {tab === "pos" && (
          <>
            <JobPoList pos={pos} action={<NewPoButton jobId={job.id} />} />
            <MissingMaterials items={openItems} />
          </>
        )}
        {tab === "checklist" && (
          <ChecklistCard jobId={job.id} tasks={tasks.map((t) => ({ id: t.id, title: t.title, dueOn: t.dueOn, done: Boolean(t.doneAt), doneByName: t.doneByName }))} templates={templates.map(({ id, name }) => ({ id, name }))} today={today} />
        )}
        {tab === "crew" && <WorkCard jobId={job.id} work={costs.work} crew={crew} today={today} fromBooks={costs.fromBooks} />}
        {tab === "costs" && costs.fromBooks && <BooksCostCard jobId={job.id} costs={costs} kathyJobUrl={costs.booksJobId ? `${kathyUrl()}/jobs/${costs.booksJobId}` : null} />}
        {tab === "costs" && <ExpenseCard jobId={job.id} expenses={costs.expenses} today={today} locked={costs.fromBooks} />}
        {tab === "notes" && (
          <>
            {job.notes && (
              <section className="card p-4">
                <h2 className="font-semibold">Job notes</h2>
                <p className="mt-1 text-sm whitespace-pre-line text-gray-700">{job.notes}</p>
              </section>
            )}
            <section className="card p-4">
              <h2 className="font-semibold">Activity</h2>
              {log.length === 0 && <p className="mt-2 text-sm text-gray-600">Nothing yet.</p>}
              <ul className="mt-2 space-y-3 text-sm">
                {log.map((a) => (
                  <li key={a.id}>
                    {a.body}
                    <div className="text-xs text-gray-500">
                      {a.user?.name ?? "System"}, {formatDateTime(a.createdAt)}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </section>
    </div>
  );
}

function Row({ label, value, note, warn }: { label: string; value: string; note?: string; warn?: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-gray-600">{label}</dt>
      <dd className="text-right font-medium tabular-nums">
        {value}
        {note && <div className={`text-xs font-normal ${warn ? "text-red-700" : "text-gray-500"}`}>{note}</div>}
      </dd>
    </div>
  );
}
