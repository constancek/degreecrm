import { visitRow } from "@/lib/visit-row";
import { RecordPhotos } from "@/app/(crm)/photos/record-photos";
import { CustomFieldsCard } from "@/components/records/custom-fields-card";
import { recordFields } from "@/lib/services/custom-fields";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { StaffActor } from "@/lib/session";
import { NotFoundError, runsService } from "@/lib/services/actor";
import { balanceCents, getJob } from "@/lib/services/jobs";
import { listFieldStaff } from "@/lib/services/users";
import { formatCents, percentOf } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { formatAddress } from "@/lib/notifications/discord-embeds";
import { RecordFinalPaymentForm, ScheduleVisitForm, VisitList } from "@/components/ops/ops-forms";
import { JobCostCard } from "@/components/ops/job-costs";
import { BooksCostCard } from "@/components/ops/books-costs";
import { kathyUrl } from "@/lib/integrations/kathy";
import { ChecklistCard, ExpenseCard, WorkCard } from "@/components/ops/job-work";
import { easternYmd } from "@/lib/services/dispatch";
import { crewOptions, jobCosts, listChecklistTemplates, listTasks } from "@/lib/services/work";
import { JobPoList } from "@/components/ops/job-pos";
import { listPurchaseOrders } from "@/lib/services/purchase-orders";
import { NewPoButton } from "../remodel-parts";
import { InvoiceButton, JobDurationForm, MilestoneInvoiceButton } from "./job-parts";
import { JobProgress, type ProgressStep } from "@/components/ops/job-progress";

const when = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
const STATUS_TONE: Record<string, string> = { completed: "bg-green-100 text-green-800", paid: "bg-green-100 text-green-800", invoiced: "bg-blue-100 text-blue-800", in_progress: "bg-amber-100 text-amber-800", cancelled: "bg-gray-200 text-gray-700" };

/** Schedule → On my way → Start → Finish → Invoice → Pay, from the job's visits and money. */
function progressSteps(job: Awaited<ReturnType<typeof getJob>>, balance: number, canRun: boolean, canText: boolean): ProgressStep[] {
  const live = job.visits.filter((v) => v.status !== "cancelled" && v.kind === "job");
  const current = live.find((v) => ["scheduled", "en_route", "in_progress"].includes(v.status)) ?? live.at(-1);
  const open = ["unscheduled", "scheduled", "in_progress"].includes(job.status);
  const who = current?.tech?.name ?? "the tech";
  const lastVisit = live.filter((v) => v.id !== current?.id && ["scheduled", "en_route", "in_progress"].includes(v.status)).length === 0;
  const status = (st: "en_route" | "in_progress" | "done", title: string, body: string) => (canRun && current ? { kind: "status" as const, visitId: current.id, status: st, title, body, canText } : undefined);
  const onJobMins = current?.startedAt && current.completedAt ? Math.round((current.completedAt.getTime() - current.startedAt.getTime()) / 60000) : null;
  const lastPay = job.payments.filter((p) => p.status === "succeeded").at(-1);
  return [
    { key: "schedule", label: "Schedule", done: live.length > 0, at: current ? when(current.start) : undefined, note: live.length > 1 ? `${live.length} visits` : undefined, action: canRun && open ? { kind: "anchor", href: "#schedule" } : undefined },
    {
      key: "omw",
      label: "On my way",
      done: Boolean(current?.enRouteAt || current?.startedAt),
      at: current?.enRouteAt ? when(current.enRouteAt) : undefined,
      action: current?.status === "scheduled" && current.techId ? status("en_route", "On my way", `Marks ${who} on the way now and starts the travel clock.`) : undefined,
    },
    {
      key: "start",
      label: "Start",
      done: Boolean(current?.startedAt),
      at: current?.startedAt ? when(current.startedAt) : undefined,
      action: current && ["scheduled", "en_route"].includes(current.status) && current.techId ? status("in_progress", "Start the job", `Marks ${who} on site and starts the on-the-job clock. The job moves to In progress.`) : undefined,
    },
    {
      key: "finish",
      label: "Finish",
      done: current?.status === "done",
      at: current?.completedAt ? when(current.completedAt) : undefined,
      note: onJobMins !== null ? `on job: ${onJobMins < 60 ? `${onJobMins} min` : `${Math.floor(onJobMins / 60)} h ${onJobMins % 60} min`}` : undefined,
      action: current?.status === "in_progress" ? status("done", "Finish the visit", lastVisit ? "Stops the on-the-job clock. This is the last open visit, so the job is marked complete and the final invoice is created in QuickBooks and emailed to the customer." : "Stops the on-the-job clock. The job stays open for its other visits.") : undefined,
    },
    {
      key: "invoice",
      label: "Invoice",
      done: Boolean(job.quickbooksInvoiceId) || balance <= 0,
      action: canRun && balance > 0 && !job.quickbooksInvoiceId && ["completed", "in_progress", "scheduled"].includes(job.status) ? { kind: "invoice", jobId: job.id } : undefined,
    },
    {
      key: "pay",
      label: "Pay",
      done: balance <= 0,
      at: balance <= 0 && lastPay ? when(lastPay.createdAt) : undefined,
      note: balance > 0 ? `Due ${formatCents(balance, { cents: true })}` : "Paid",
      action: canRun && balance > 0 ? { kind: "anchor", href: "#record-payment" } : undefined,
    },
  ];
}

/** Degree: a job from a signed estimate (visits, scope, QuickBooks money). */
export async function ServiceJob({ user, id }: { user: StaffActor; id: string }) {
  const job = await getJob(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const staff = runsService(user) ? await listFieldStaff() : [];
  const balance = balanceCents(job);
  const option = job.proposal.options.find((o) => o.id === (job.proposal.signedOptionId ?? job.proposal.selectedOptionId));
  const address = formatAddress(job.lead.property);
  const canRun = runsService(user);
  const office = canRun
    ? await Promise.all([jobCosts(user, job.id), crewOptions(user, job.companyId), listTasks(user, job.id), listChecklistTemplates(user, job.companyId)]).then(([costs, crew, tasks, templates]) => ({ costs, crew, tasks, templates }))
    : null;
  const today = easternYmd(new Date());
  const pos = canRun ? await listPurchaseOrders(user, { companyId: job.companyId, jobId: job.id, filter: "all" }) : [];
  const moreFields = await recordFields(user, "job", job.id).catch(() => []);

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4 p-4 md:grid-cols-[1fr_280px] lg:grid-cols-[1fr_340px]">
      <div className="space-y-4">
        <div>
          <nav aria-label="Breadcrumb" className="text-sm text-gray-500">
            <Link href="/jobs" className="text-brand hover:underline">
              Jobs
            </Link>
            {" › "}
            <Link href={`/leads/${job.leadId}`} className="text-brand hover:underline">
              {job.lead.customer.name}
            </Link>
          </nav>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">{job.title}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-gray-500">
            <span className={`rounded px-2 py-0.5 text-xs font-medium capitalize ${STATUS_TONE[job.status] ?? "bg-gray-100 text-gray-700"}`}>{job.status.replace("_", " ")}</span>
            {address}
            {job.lead.customer.phone ? `, ${formatPhone(job.lead.customer.phone)}` : ""}
          </p>
        </div>

        <JobProgress steps={progressSteps(job, balance, canRun, Boolean(job.lead.customer.phone) && !job.lead.customer.smsOptOut)} />

        <section id="schedule" className="card scroll-mt-20 p-4">
          <h2 className="font-semibold">Visits</h2>
          <div className="mt-2">
            <VisitList
              canEdit={canRun}
              visits={job.visits.map(visitRow)}
              techs={staff.map((s) => ({ id: s.id, name: s.name }))}
              canText={Boolean(job.lead.customer.phone) && !job.lead.customer.smsOptOut}
            />
          </div>
          {canRun && ["unscheduled", "scheduled", "in_progress"].includes(job.status) && (
            <div className="mt-4 border-t pt-4">
              <h3 className="mb-2 text-sm font-semibold">Schedule a job visit</h3>
              <ScheduleVisitForm
                leadId={job.leadId}
                jobId={job.id}
                kind="job"
                techs={staff.map((s) => ({ id: s.id, name: s.name }))}
                defaultTechId={job.assignedToId}
                defaultHours={Math.min(job.durationHours, 10)}
              />
              <p className="mt-2 text-xs text-gray-500">
                Multi-day jobs get one visit per day. Or drag it onto the <Link href="/dispatch" className="underline">dispatch board</Link>.
              </p>
            </div>
          )}
        </section>

        {option && (
          <section className="card p-4">
            <h2 className="font-semibold">Scope: {option.title}</h2>
            <ul className="mt-2 list-disc pl-5 text-sm text-gray-700">
              {option.lineItems.filter((l) => !l.isOptional).map((l) => (
                <li key={l.id}>
                  {l.description}
                  {l.qty !== 1 ? ` × ${l.qty} ${l.unit}` : ""}
                </li>
              ))}
            </ul>
            <Link href={`/proposals/${job.proposalId}`} className="mt-2 inline-block text-sm text-brand underline">
              Signed proposal
            </Link>
          </section>
        )}
        {office && <ChecklistCard jobId={job.id} tasks={office.tasks.map((t) => ({ id: t.id, title: t.title, dueOn: t.dueOn, done: Boolean(t.doneAt), doneByName: t.doneByName }))} templates={office.templates.map(({ id, name }) => ({ id, name }))} today={today} />}
        {canRun && <JobPoList pos={pos} action={<NewPoButton jobId={job.id} />} />}
        {office && <WorkCard jobId={job.id} work={office.costs.work} crew={office.crew} today={today} fromBooks={office.costs.fromBooks} />}
        {office?.costs.fromBooks && <BooksCostCard jobId={job.id} costs={office.costs} kathyJobUrl={office.costs.booksJobId ? `${kathyUrl()}/jobs/${office.costs.booksJobId}` : null} />}
        {office && <ExpenseCard jobId={job.id} expenses={office.costs.expenses} today={today} locked={office.costs.fromBooks} />}
      </div>

      <aside className="space-y-4">
        <section className="card space-y-1 p-4 text-sm">
          <h2 className="font-semibold">Money</h2>
          <p>Total {formatCents(job.totalCents, { cents: true })}</p>
          {job.payments.map((p) => (
            <p key={p.id} className={p.status === "succeeded" ? "text-gray-700" : "text-red-700"}>
              {p.kind}, {p.method.replace("_", " ")}
              {p.cardLast4 ? ` •••• ${p.cardLast4}` : ""}, {formatCents(p.amountCents, { cents: true })} {p.status !== "succeeded" ? `(${p.status})` : ""}
            </p>
          ))}
          <p className="pt-1 font-semibold">Balance {formatCents(Math.max(0, balance), { cents: true })}</p>
          {job.invoiceLink && (
            <a href={job.invoiceLink} target="_blank" rel="noreferrer" className="text-brand underline">
              QuickBooks invoice
            </a>
          )}
        </section>
        {office && <JobCostCard jobId={job.id} costs={office.costs} priceLabel="Price before tax" />}
        {job.proposal.milestones.length > 0 && (
          <section className="card p-4 text-sm">
            <h2 className="font-semibold">Payment schedule</h2>
            <ul className="mt-2 divide-y">
              {job.proposal.milestones.map((m, i, all) => {
                const last = i === all.length - 1;
                return (
                  <li key={m.id} className="flex min-h-11 items-center justify-between gap-2 py-1.5">
                    <span>
                      {m.label} <span className="text-gray-600">, {m.percent}%, {formatCents(m.amountCents ?? percentOf(job.totalCents, m.percent), { cents: true })}</span>
                      {m.paidAt ? (
                        <span className="block text-xs text-green-800">Paid</span>
                      ) : m.invoiceId ? (
                        <span className="block text-xs text-gray-600">
                          Invoiced{" "}
                          {m.invoiceLink && (
                            <a href={m.invoiceLink} target="_blank" rel="noreferrer" className="text-brand underline">
                              view
                            </a>
                          )}
                        </span>
                      ) : last ? (
                        <span className="block text-xs text-gray-600">Billed as the final invoice</span>
                      ) : null}
                    </span>
                    {canRun && !last && !m.invoiceId && <MilestoneInvoiceButton jobId={job.id} milestoneId={m.id} label={m.label} />}
                  </li>
                );
              })}
            </ul>
          </section>
        )}
        {canRun && balance > 0 && !job.quickbooksInvoiceId && ["completed", "in_progress", "scheduled"].includes(job.status) && (
          <section className="card p-4 text-sm">
            <h2 className="font-semibold">Final invoice</h2>
            <p className="mt-1 text-gray-600">Created automatically when the last visit is completed. You can also send it now.</p>
            <div className="mt-2">
              <InvoiceButton jobId={job.id} />
            </div>
          </section>
        )}
        {canRun && balance > 0 && (
          <section id="record-payment" className="card scroll-mt-20 p-4">
            <h2 className="mb-2 text-sm font-semibold">Record a payment</h2>
            <RecordFinalPaymentForm jobId={job.id} defaultDollars={(balance / 100).toFixed(2)} />
          </section>
        )}
        {canRun && (
          <section className="card p-4">
            <JobDurationForm jobId={job.id} hours={job.durationHours} />
          </section>
        )}
        <CustomFieldsCard record="job" id={job.id} fields={moreFields} canEdit={canRun} />
        <RecordPhotos user={user} job={job.id} />
      </aside>
    </div>
  );
}
