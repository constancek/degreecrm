import Link from "next/link";
import { notFound } from "next/navigation";
import { JobCostCard } from "@/components/ops/job-costs";
import { JobInvoices } from "@/components/ops/job-invoices";
import { JobPoList, MissingMaterials } from "@/components/ops/job-pos";
import { ChecklistCard, ExpenseCard, WorkCard } from "@/components/ops/job-work";
import { Badge } from "@/components/ui/badge";
import { formatDateTime, formatYmd } from "@/lib/format";
import { JOB_STATUS_LABEL, JOB_STATUS_TONE } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { NotFoundError } from "@/lib/services/actor";
import { contractSummary, listInvoices } from "@/lib/services/invoices";
import { listPurchaseOrders, summarizePos } from "@/lib/services/purchase-orders";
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
  const changedAt = (st: RemodelStatus) => log.find((a) => a.type === "job_status" && a.body === `Status changed to ${JOB_STATUS_LABEL[st]}`)?.createdAt;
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
  steps.push({ key: "invoiced", label: "Invoiced", done: sums.billedCents > 0, note: sums.billedCents > 0 && sums.toBillCents > 0 ? `${formatCents(sums.toBillCents)} left to bill` : undefined, action: { kind: "anchor", href: "#invoices" } });
  steps.push({ key: "paid", label: "Paid", done: paid, note: sums.owedCents > 0 ? `Owed ${formatCents(sums.owedCents)}` : paid ? "Paid in full" : undefined, action: sums.owedCents > 0 ? { kind: "anchor", href: "#invoices" } : undefined });
  return steps;
}

/** Bulldog: a remodel job with its materials and money. */
export async function RemodelJob({ user, id }: { user: StaffActor; id: string }) {
  const job = await getRemodelJob(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const [pos, log, costs, crew, tasks, templates, invoices] = await Promise.all([
    listPurchaseOrders(user, { companyId: job.companyId, jobId: id, filter: "all" }),
    jobActivity(id),
    jobCosts(user, id),
    crewOptions(user, job.companyId),
    listTasks(user, id),
    listChecklistTemplates(user, job.companyId),
    listInvoices(user, { companyId: job.companyId, jobId: id, filter: "all" }),
  ]);
  const today = easternYmd(new Date());
  const { committedCents, paidCents, unpaidCents, openItems } = summarizePos(pos);
  const over = job.materialsBudgetCents > 0 && committedCents > job.materialsBudgetCents;
  const p = job.property;
  const address = p ? `${p.street}, ${p.city}, ${p.state} ${p.zip ?? ""}`.trim() : "";
  const c = job.customer;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4">
      <div>
        <nav aria-label="Breadcrumb" className="text-sm text-gray-500">
          <Link href="/jobs" className="text-brand hover:underline">
            Jobs
          </Link>
          {" › "}
          {job.number}
        </nav>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-3xl font-semibold tracking-tight">{job.title}</h1>
          <Badge label={JOB_STATUS_LABEL[job.status]} tone={JOB_STATUS_TONE[job.status]} />
          <div className="flex gap-2 sm:ml-auto">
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
          </div>
        </div>
        <p className="text-sm text-gray-600">
          {job.number} ·{" "}
          <Link href={`/customers/${c.id}`} className="underline">
            {c.name}
          </Link>
          {address && ` · ${address}`}
          {c.phone && (
            <>
              {" · "}
              <a href={`tel:${c.phone}`} className="underline">
                {formatPhone(c.phone)}
              </a>
            </>
          )}
        </p>
        {c.doNotService && <p className="text-sm font-medium text-red-700">This customer is marked do not service{c.doNotServiceReason && `: ${c.doNotServiceReason}`}</p>}
        {(job.startDate || job.endDate) && (
          <p className="text-sm text-gray-600">
            {[job.startDate && `Starts ${formatYmd(job.startDate)}`, job.endDate && `target finish ${formatYmd(job.endDate)}`].filter(Boolean).join(", ")}
          </p>
        )}
      </div>
      {job.status !== "cancelled" && <JobProgress steps={remodelSteps(job, log, contractSummary(job.totalCents, invoices))} />}

      <dl className="card grid grid-cols-2 gap-x-6 gap-y-3 p-4 text-sm md:grid-cols-4">
        <Figure label="Contract price" value={job.totalCents ? formatCents(job.totalCents) : "Not set"} />
        <Figure
          label="On purchase orders"
          value={formatCents(committedCents, { cents: true })}
          note={job.materialsBudgetCents ? `${over ? `${formatCents(committedCents - job.materialsBudgetCents)} over the ` : "of "}${formatCents(job.materialsBudgetCents)} budget` : "No budget set"}
          warn={over}
        />
        <Figure label="Paid to vendors" value={formatCents(paidCents, { cents: true })} note={unpaidCents > 0 ? `${formatCents(unpaidCents, { cents: true })} unpaid` : undefined} />
        <Figure label="Items not here yet" value={String(openItems.length)} />
      </dl>

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="space-y-4">
          <ChecklistCard jobId={job.id} tasks={tasks.map((t) => ({ id: t.id, title: t.title, dueOn: t.dueOn, done: Boolean(t.doneAt), doneByName: t.doneByName }))} templates={templates.map(({ id, name }) => ({ id, name }))} today={today} />
          <div id="invoices" className="scroll-mt-20">
            <JobInvoices jobId={job.id} invoices={invoices} sums={contractSummary(job.totalCents, invoices)} />
          </div>
          <JobPoList pos={pos} action={<NewPoButton jobId={job.id} />} />
          <MissingMaterials items={openItems} />
          <WorkCard jobId={job.id} work={costs.work} crew={crew} today={today} />
          <ExpenseCard jobId={job.id} expenses={costs.expenses} today={today} />
        </div>
        <aside className="space-y-4">
          <JobCostCard costs={costs} priceLabel="Contract price" />
          {job.notes && (
            <section className="card p-4">
              <h2 className="font-semibold">Notes</h2>
              <p className="mt-1 text-sm whitespace-pre-line text-gray-700">{job.notes}</p>
            </section>
          )}
          <section className="card p-4">
            <h2 className="font-semibold">Activity</h2>
            <ul className="mt-2 max-h-96 space-y-2 overflow-y-auto text-sm">
              {log.map((a) => (
                <li key={a.id}>
                  {a.body}
                  <div className="text-xs text-gray-500">
                    {a.user?.name ?? "System"} · {formatDateTime(a.createdAt)}
                  </div>
                </li>
              ))}
            </ul>
          </section>
          {user.role === "owner" && <DeleteJobButton jobId={job.id} name={job.title} poCount={pos.length} />}
        </aside>
      </div>
    </div>
  );
}

function Figure({ label, value, note, warn }: { label: string; value: string; note?: string; warn?: boolean }) {
  return (
    <div>
      <dt className="text-gray-600">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
      {note && <dd className={warn ? "text-red-700" : "text-gray-500"}>{note}</dd>}
    </div>
  );
}
