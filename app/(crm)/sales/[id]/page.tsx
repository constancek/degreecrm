import { DealSourceInput } from "../deal-fields";
import { typeColor } from "@/lib/app-settings";
import { isEventColor } from "@/lib/appointment-types";
import { appSettingsOf } from "@/lib/services/app-settings";
import { ColorPicker } from "../../appointments/color-picker";
import { TellCustomer } from "../../appointments/tell-customer";
import { RecordPhotos } from "@/app/(crm)/photos/record-photos";
import { RequestCard } from "../request-card";
import { DripPanel } from "@/app/(crm)/drips/drip-panel";
import { CustomFieldsCard } from "@/components/records/custom-fields-card";
import { recordFields } from "@/lib/services/custom-fields";
import { listLeadSources } from "@/lib/services/lead-sources";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import * as I from "@/components/ui/icons";
import { ActionButton } from "@/components/ui/action-button";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import { leadSourceOf } from "@/lib/customer-source";
import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import { formatDateTime, timeAgo } from "@/lib/format";
import { JOB_STATUS_LABEL, JOB_STATUS_TONE } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import { formatAddress } from "@/lib/notifications/discord-embeds";
import { formatPhone } from "@/lib/phone";
import { NotFoundError } from "@/lib/services/actor";
import { dealOwners, dealValue, getDeal } from "@/lib/services/deals";
import { easternYmd } from "@/lib/services/dispatch";
import { requireOffice } from "@/lib/session";
import { dealNoteAction, deleteDealAction, scheduleDealAction, updateDealAction, winDealAction } from "../../deal-actions";
import { dealMoveChoices } from "@/lib/services/pipeline-stages";
import { listCompanyCalendars } from "@/lib/services/company-calendars";
import { DealPipelinePicker, MoveDeal } from "../deal-parts";
import { listPipelines, pipelineColumn } from "@/lib/services/pipelines";
import { dealQuoteAction } from "../../quote-actions";
import { QUOTE_STATUS_LABEL, QUOTE_STATUS_TONE } from "@/lib/quote-math";
import { quotesForJob } from "@/lib/services/quotes";
import { scheduleUsers } from "@/lib/services/job-schedule";
import { tasksFor } from "@/lib/services/tasks";
import { LabelPicker } from "@/components/ops/label-picker";
import { listJobLabels } from "@/lib/services/job-extras";
import { db } from "@/lib/db";
import { setDealLabelAction } from "../../job-extras-actions";
import { saveTaskAction } from "../../task-actions";
import { TaskFields, TaskList } from "../../tasks/task-list";

export const metadata: Metadata = { title: "Deal" };

const fmt = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).format(d);
const hhmm = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);

export default async function DealPage({ params, searchParams }: PageProps<"/sales/[id]">) {
  const user = await requireOffice();
  const { id } = await params;
  const sp = await searchParams;
  const tab = sp.tab === "estimate" ? "estimate" : sp.tab === "tasks" ? "tasks" : "notes";
  const d = await getDeal(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const c = d.customer;
  const p = d.property ?? c.properties[0] ?? null;
  const address = p ? formatAddress(p) : "";
  const won = d.stage === "won";
  const quotes = d.job ? await quotesForJob(user, d.companyId, d.job.id) : [];
  const [tasks, taskUsers, allLabels, onDeal, sources, calendars, sellers] = await Promise.all([
    tasksFor(user, { dealId: d.id }),
    scheduleUsers(user, d.companyId),
    listJobLabels(user, d.companyId),
    db.jobLabel.findMany({ where: { deals: { some: { id: d.id } } }, select: { id: true } }),
    listLeadSources(user, d.companyId),
    listCompanyCalendars(user, d.companyId),
    dealOwners(user, d.companyId),
  ]);
  const { eventTypes } = await appSettingsOf(d.companyId);
  const apptMinutes = d.appointmentAt && d.appointmentEnd ? Math.round((d.appointmentEnd.getTime() - d.appointmentAt.getTime()) / 60_000) : 60;
  const openTasks = tasks.filter((t) => !t.doneAt).length;
  const moreFields = await recordFields(user, "deal", d.id).catch(() => []);

  return (
    <div className="grid w-full flex-1 lg:grid-cols-[340px_1fr]">
      <aside aria-label="Deal details" className="space-y-5 border-gray-200 p-5 lg:border-r">
        <div>
          <nav aria-label="Breadcrumb" className="text-sm text-gray-500">
            <Link href="/sales" className="text-brand hover:underline">
              Sales pipeline
            </Link>
            {" › "}
            Deal
          </nav>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">{d.title}</h1>
          <p className="mt-0.5 text-sm text-gray-500">
            Created {timeAgo(d.createdAt)} · Salesperson: {d.owner?.name ?? "nobody"}
            {d.archivedAt && " · Archived"}
          </p>
          <LabelPicker all={allLabels} on={new Set(onDeal.map((l) => l.id))} toggle={(labelId, add) => setDealLabelAction.bind(null, d.id, labelId, add)} />
          <div className="mt-3 flex flex-wrap gap-2">
            <FormDialog button="Edit deal" title={`Edit ${d.title}`} wide action={updateDealAction.bind(null, id)}>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="sm:col-span-2">
                  <span className="label">Deal name</span>
                  <input name="title" className="input" defaultValue={d.title} required maxLength={200} />
                </label>
                <DealSourceInput sources={sources.map((s) => s.name)} value={d.source} />
                <label>
                  <span className="label">Salesperson</span>
                  <select name="ownerId" className="input" defaultValue={d.ownerId ?? ""}>
                    <option value="">Nobody</option>
                    {sellers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="label">Expected value ($)</span>
                  <input name="value" className="input" inputMode="decimal" defaultValue={d.valueCents ? (d.valueCents / 100).toFixed(2) : ""} />
                </label>
                <label className="sm:col-span-2">
                  <span className="label">Notes</span>
                  <textarea name="notes" className="input" rows={4} defaultValue={d.notes} maxLength={10_000} />
                </label>
              </div>
            </FormDialog>
            {!won && (
              <FormDialog
                button={d.appointmentAt ? "Change appointment" : "New Appt"}
                title="Appointment"
                submit="Save appointment"
                defaultOpen={sp.schedule === "1"}
                action={scheduleDealAction.bind(null, id)}
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <label>
                    <span className="label">Date</span>
                    <input name="date" type="date" className="input" required defaultValue={d.appointmentAt ? easternYmd(d.appointmentAt) : ""} />
                  </label>
                  <label>
                    <span className="label">Time</span>
                    <input name="time" type="time" className="input" required defaultValue={d.appointmentAt ? hhmm(d.appointmentAt) : "09:00"} />
                  </label>
                  <label>
                    <span className="label">Type</span>
                    <select name="type" className="input" defaultValue={d.appointmentType || "On-Site Estimate"}>
                      {[...new Set([...eventTypes.map((t) => t.name), d.appointmentType].filter(Boolean))].map((t) => (
                        <option key={t}>{t}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="label">How long</span>
                    <select name="minutes" className="input" defaultValue={String(apptMinutes)}>
                      {[...new Set([30, 60, 90, 120, 180, 240, apptMinutes])].sort((a, b) => a - b).map((m) => (
                        <option key={m} value={m}>
                          {m < 60 ? `${m} minutes` : `${m / 60} hour${m === 60 ? "" : "s"}`}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="label">With</span>
                    <select name="userId" className="input" defaultValue={d.appointmentUserId ?? (taskUsers.some((u) => u.id === user.id) && !d.appointmentAt ? user.id : "")}>
                      <option value="">Someone else (type below)</option>
                      {taskUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className="label">Someone else&apos;s name</span>
                    <input name="with" className="input" maxLength={200} defaultValue={d.appointmentUserId ? "" : d.appointmentWith} />
                  </label>
                  {calendars.length > 0 && (
                    <label>
                      <span className="label">Calendar</span>
                      <select name="calendarId" className="input" defaultValue={d.appointmentCalendarId ?? ""}>
                        <option value="">No calendar</option>
                        {calendars.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  <div className="sm:col-span-2">
                    <ColorPicker value={isEventColor(d.appointmentColor) ? d.appointmentColor : typeColor(eventTypes, d.appointmentType || "On-Site Estimate")} />
                  </div>
                  <label className="sm:col-span-2">
                    <span className="label">Appointment Details</span>
                    <textarea name="details" className="input" rows={2} maxLength={5000} defaultValue={d.appointmentDetails} />
                  </label>
                  <TellCustomer changing={Boolean(d.appointmentAt)} />
                  <p className="text-xs text-gray-500 sm:col-span-2">
                    The salesperson gets it in their Google Calendar if they&apos;ve connected it. Saving checks
                    for double booking first.
                  </p>
                </div>
              </FormDialog>
            )}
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
              {(d.source || leadSourceOf(c.notes)) && <div className="pl-6 text-gray-600">{d.source || leadSourceOf(c.notes)}</div>}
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
              <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} target="_blank" rel="noreferrer" className="flex items-start gap-2 p-3 text-brand hover:underline">
                <I.MapPinIcon className="mt-0.5 size-4 shrink-0 text-gray-400" /> {address}
              </a>
            )}
          </div>
          {c.doNotService && <p className="mt-2 text-sm font-medium text-red-700">This customer is marked do not service{c.doNotServiceReason && `: ${c.doNotServiceReason}`}</p>}
        </section>

        <section aria-labelledby="deal-info" className="border-t border-gray-200 pt-4 text-sm">
          <h2 id="deal-info" className="font-semibold text-gray-900">
            Deal info
          </h2>
          <dl className="mt-2 space-y-1">
            <div className="flex justify-between gap-3">
              <dt className="text-gray-600">Value</dt>
              <dd className="font-medium tabular-nums">{formatCents(dealValue(d), { cents: true })}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="text-gray-600">Appointment</dt>
              <dd className="text-right font-medium">
                {d.appointmentAt ? fmt(d.appointmentAt) : "Not scheduled"}
                {d.appointmentAt && d.appointmentEnd && <span className="font-normal text-gray-600"> to {new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }).format(d.appointmentEnd)}</span>}
                {d.appointmentAt && (d.appointmentType || d.appointmentWith) && (
                  <div className="text-xs font-normal text-gray-500">{[d.appointmentType, d.appointmentWith && `with ${d.appointmentWith}`].filter(Boolean).join(" ")}</div>
                )}
                {d.appointmentAt && d.appointmentDetails && <div className="text-xs font-normal whitespace-pre-wrap text-gray-600">{d.appointmentDetails}</div>}
                {d.appointmentAt && d.syncState === "synced" && <div className="text-xs font-normal text-gray-500">In their Google Calendar</div>}
                {d.appointmentAt && d.syncState === "error" && <div className="text-xs font-normal text-amber-700">Google Calendar copy failed; retrying</div>}
              </dd>
            </div>
            {d.wonAt && (
              <div className="flex justify-between gap-3">
                <dt className="text-gray-600">Won</dt>
                <dd className="font-medium">{formatDateTime(d.wonAt)}</dd>
              </div>
            )}
          </dl>
          {d.notes && <p className="mt-3 whitespace-pre-line text-gray-700">{d.notes}</p>}
        </section>
        {user.role === "owner" && (
          <ActionButton className="text-sm text-gray-500 underline hover:text-red-700" ask={`Delete the deal "${d.title}"? Its estimate or job stays.`} action={deleteDealAction.bind(null, id)}>
            Delete deal
          </ActionButton>
        )}
        <RequestCard dealId={d.id} />
        <CustomFieldsCard record="deal" id={d.id} fields={moreFields} canEdit={true} />
        <DripPanel user={user} card={{ dealId: d.id }} />
        <RecordPhotos user={user} deal={d.id} />
      </aside>

      <section aria-label="Deal work" className="min-w-0 space-y-4 p-5">
        <div className="flex flex-wrap items-start gap-x-8 gap-y-3">
          <div>
            <div className="text-sm text-gray-500">Current stage</div>
            <div className="mt-1 flex items-center gap-3">
              <span data-testid="deal-stage" className="text-xl font-semibold text-gray-900">{DEAL_STAGE_LABEL[d.stage]}</span>
              {!won && <DealMove deal={d} user={user} />}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            <span className="text-sm text-gray-500">Updated {timeAgo(d.updatedAt)}</span>
            {!won && (
              <ActionButton className="btn-secondary" action={dealQuoteAction.bind(null, id)}>
                Create proposal
              </ActionButton>
            )}
            {!won && (
              <ActionButton className="btn-primary" ask={`Mark "${d.title}" as won? ${d.job ? `${d.job.number} moves to Scheduled.` : "A scheduled job is made at the deal's value."}`} action={winDealAction.bind(null, id)}>
                Won: make it a job
              </ActionButton>
            )}
          </div>
        </div>

        <nav aria-label="Deal sections" className="flex flex-wrap gap-2">
          {(
            [
              ["notes", `Notes (${d.activity.length})`, "bg-rose-50"],
              ["estimate", `Proposals / Jobs (${quotes.length + (d.job ? 1 : 0)})`, "bg-emerald-50"],
              ["tasks", `Tasks (${openTasks})`, "bg-sky-50"],
            ] as const
          ).map(([key, label, tone]) => (
            <Link
              key={key}
              href={key === "notes" ? `/sales/${id}` : `/sales/${id}?tab=${key}`}
              aria-current={tab === key ? "page" : undefined}
              className={`rounded-full border-2 px-4 py-1.5 text-sm whitespace-nowrap text-gray-800 ${tone} ${tab === key ? "border-brand font-semibold" : "border-transparent hover:border-gray-300"}`}
            >
              {label}
            </Link>
          ))}
        </nav>

        {tab === "estimate" &&
          quotes.map((q) => (
            <section key={q.id} aria-label={`Proposal ${q.number}`} className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <Link href={`/quotes/${q.id}`} className="font-semibold text-brand hover:underline">
                  Proposal {q.number}, {q.displayName || q.job.title}
                </Link>
                <div className="mt-1">
                  <Badge label={q.expired ? "Expired" : QUOTE_STATUS_LABEL[q.status]} tone={QUOTE_STATUS_TONE[q.status]} />
                </div>
              </div>
              <span className="text-lg font-semibold tabular-nums">{formatCents(q.acceptedTotalCents ?? q.totals.totalCents, { cents: true })}</span>
            </section>
          ))}
        {tab === "estimate" &&
          (d.job ? (
            <section className="card flex flex-wrap items-center justify-between gap-3 p-4">
              <div>
                <Link href={`/jobs/${d.job.id}`} className="font-semibold text-brand hover:underline">
                  {d.job.number} · {d.job.title}
                </Link>
                <div className="mt-1">
                  <Badge label={JOB_STATUS_LABEL[d.job.status]} tone={JOB_STATUS_TONE[d.job.status]} />
                </div>
              </div>
              <span className="text-lg font-semibold tabular-nums">{formatCents(d.job.totalCents, { cents: true })}</span>
            </section>
          ) : (
            <p className="card p-4 text-sm text-gray-600">No proposal yet. “Create proposal” starts one, with an Estimating job for it.</p>
          ))}

        {tab === "tasks" && (
          <section aria-label="Tasks" className="card p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">Tasks</h2>
              <FormDialog button="+ Add task" className="btn-primary" title="New task" action={saveTaskAction.bind(null, d.companyId, null, { dealId: d.id })}>
                <TaskFields users={taskUsers} />
              </FormDialog>
            </div>
            <TaskList tasks={tasks} users={taskUsers} today={easternYmd(new Date())} about={false} empty="No tasks on this deal." />
          </section>
        )}
        {tab === "notes" && (
          <section className="card p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold">Notes and history</h2>
              <FormDialog button="Add Note" title="Add a note" submit="Save note" action={dealNoteAction.bind(null, id)}>
                <label className="block">
                  <span className="label">Note</span>
                  <textarea name="note" className="input" rows={4} required maxLength={10_000} />
                </label>
              </FormDialog>
            </div>
            {d.activity.length === 0 && <p className="mt-2 text-sm text-gray-600">Nothing yet.</p>}
            <ul className="mt-3 space-y-3 text-sm">
              {d.activity.map((a) => {
                const cat = (a.data as { category?: string } | null)?.category;
                return (
                  <li key={a.id} className={`rounded-lg p-3 ${a.type === "note" ? "bg-gray-50" : ""}`}>
                    {cat && <div className="mb-1 text-xs font-medium text-gray-500">{cat}</div>}
                    <p className="break-words whitespace-pre-line">{a.body ?? a.type.replaceAll("_", " ")}</p>
                    <div className="mt-1 text-xs text-gray-500">
                      {a.user?.name ?? (a.data && (a.data as { source?: string }).source === "dripjobs" ? "From DripJobs" : "System")}, {formatDateTime(a.createdAt)}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </section>
    </div>
  );
}

/** "Move" for a deal: its pipeline's stages (or the sales board's), plus which pipeline it's on when there are others. */
async function DealMove({ deal, user }: { deal: { id: string; title: string; companyId: string; stage: string; customStageId: string | null; pipelineId: string | null }; user: Awaited<ReturnType<typeof requireOffice>> }) {
  const pipelines = await listPipelines(user, deal.companyId);
  const pipe = pipelines.find((p) => p.id === deal.pipelineId);
  const column = pipe ? pipelineColumn(deal, pipe.stages) : deal.customStageId ? `c:${deal.customStageId}` : deal.stage;
  const choices = pipe ? pipe.stages.map((st) => ({ key: `c:${st.id}`, label: st.name })) : await dealMoveChoices(deal.companyId);
  return (
    <div className="flex flex-wrap items-start gap-2">
      <MoveDeal dealId={deal.id} title={deal.title} column={column} choices={choices} />
      {pipelines.length > 0 && <DealPipelinePicker dealId={deal.id} title={deal.title} current={pipe?.id ?? ""} pipelines={pipelines.map((p) => ({ id: p.id, name: p.name }))} />}
    </div>
  );
}
