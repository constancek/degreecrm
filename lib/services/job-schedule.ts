// Bulldog's Job Schedule (DripJobs-style): days on a remodel job (crew work, inspections, deliveries, meetings) shown on
// a month / 3-day calendar with crew, user and event-type filters. A record of the plan only: nothing is texted to the
// crew and no one is dispatched from here. The job's planned start/finish widen to cover its events (never shrink).

import { z } from "zod";
import { db } from "@/lib/db";
import type { JobEventType } from "@/generated/prisma/client";
import { NotFoundError, ValidationError, canWorkIn, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { requireCompany } from "./companies";

const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);

export const JOB_EVENT_TYPES: JobEventType[] = ["work", "inspection", "delivery", "meeting", "other"];
export const JOB_EVENT_LABEL: Record<JobEventType, string> = { work: "Crew work", inspection: "Inspection", delivery: "Delivery", meeting: "Meeting", other: "Other" };

const ymd = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date")
  .refine((v) => !Number.isNaN(Date.parse(`${v}T12:00:00Z`)), "Pick a real date");
const hhmm = z.union([z.literal(""), z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Times look like 08:00")]);

const eventInput = z
  .object({
    type: z.enum(["work", "inspection", "delivery", "meeting", "other"]),
    title: z.string().trim().max(200),
    startDate: ymd,
    endDate: ymd,
    startTime: hhmm,
    endTime: hhmm,
    crewIds: z.array(z.string().min(1)).max(50),
    userId: z.string().nullable(),
    notes: z.string().trim().max(5_000),
  })
  .refine((e) => e.endDate >= e.startDate, { message: "The last day can't be before the first", path: ["endDate"] })
  .refine((e) => !(e.startTime && e.endTime && e.startDate === e.endDate && e.endTime <= e.startTime), { message: "The end time should be after the start time", path: ["endTime"] });
export type JobEventInput = z.input<typeof eventInput>;

async function remodelJob(actor: Actor, jobId: string) {
  const job = await db.job.findUnique({ where: { id: jobId }, include: { company: { select: { kind: true } } } });
  if (!job || !canWorkIn(actor, job.companyId)) throw new NotFoundError("Job not found");
  if (job.company.kind !== "remodel") throw new ValidationError("The job schedule is for remodeling jobs");
  return job;
}

/** Staff who can be put in charge of a day: active people who work in this company. */
export async function scheduleUsers(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  return db.user.findMany({ where: { active: true, OR: [{ role: "owner" }, { role: "office", companyIds: { has: companyId } }] }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

/** The company's crew (1099 subs and day laborers who aren't turned off). */
export async function scheduleCrew(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const rows = await db.worker.findMany({ where: { companyIds: { has: companyId }, status: { not: "inactive" } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true } });
  return rows.map((w) => ({ id: w.id, name: `${w.firstName} ${w.lastName}`.trim() }));
}

const range = (e: { startDate: string; endDate: string }) => (e.startDate === e.endDate ? e.startDate : `${e.startDate} to ${e.endDate}`);

export async function saveJobEvent(actor: Actor, jobId: string, eventId: string | null, raw: JobEventInput) {
  const input = eventInput.parse(raw);
  const job = await remodelJob(actor, jobId);
  const crewIds = [...new Set(input.crewIds)];
  if (crewIds.length) {
    const ok = await db.worker.count({ where: { id: { in: crewIds }, companyIds: { has: job.companyId }, status: { not: "inactive" } } });
    if (ok !== crewIds.length) throw new ValidationError("Pick crew who work for this company");
  }
  if (input.userId && !(await scheduleUsers(actor, job.companyId)).some((u) => u.id === input.userId)) throw new ValidationError("Pick someone who works in this company");
  return db.$transaction(async (tx) => {
    if (eventId) {
      const old = await tx.jobEvent.findUnique({ where: { id: eventId } });
      if (!old || old.jobId !== jobId) throw new NotFoundError("Schedule item not found");
    }
    const data = { ...input, crewIds };
    const ev = eventId ? await tx.jobEvent.update({ where: { id: eventId }, data }) : await tx.jobEvent.create({ data: { ...data, jobId, companyId: job.companyId, createdByName: nameOf(actor) } });
    // The job's planned dates widen to cover the schedule.
    const all = await tx.jobEvent.findMany({ where: { jobId }, select: { startDate: true, endDate: true } });
    const first = all.reduce((m, e) => (e.startDate < m ? e.startDate : m), all[0]!.startDate);
    const last = all.reduce((m, e) => (e.endDate > m ? e.endDate : m), all[0]!.endDate);
    const startDate = !job.startDate || first < job.startDate ? first : job.startDate;
    const endDate = !job.endDate || last > job.endDate ? last : job.endDate;
    if (startDate !== job.startDate || endDate !== job.endDate) await tx.job.update({ where: { id: jobId }, data: { startDate, endDate } });
    await recordActivity(tx, actor, { type: "job_scheduled", jobId, body: `${eventId ? "Schedule changed" : "Scheduled"}: ${input.title || JOB_EVENT_LABEL[input.type]}, ${range(input)}` });
    return ev;
  });
}

export async function deleteJobEvent(actor: Actor, eventId: string) {
  const ev = await db.jobEvent.findUnique({ where: { id: eventId } });
  if (!ev || !canWorkIn(actor, ev.companyId)) throw new NotFoundError("Schedule item not found");
  await db.$transaction(async (tx) => {
    await tx.jobEvent.delete({ where: { id: eventId } });
    await recordActivity(tx, actor, { type: "job_scheduled", jobId: ev.jobId, body: `Taken off the schedule: ${ev.title || JOB_EVENT_LABEL[ev.type]}, ${range(ev)}` });
  });
  return { jobId: ev.jobId };
}

const eventInclude = { job: { select: { id: true, number: true, title: true, status: true, customer: { select: { name: true } }, property: { select: { street: true, city: true } } } }, user: { select: { id: true, name: true } } } as const;

/** Schedule items that touch [from, to] (YYYY-MM-DD, inclusive), with the filters the page offers. */
export async function scheduleEvents(actor: Actor, companyId: string, opts: { from: string; to: string; crewId?: string; userId?: string; type?: JobEventType }) {
  requireCompany(actor, companyId);
  const [rows, crew] = await Promise.all([
    db.jobEvent.findMany({
      where: {
        companyId,
        startDate: { lte: opts.to },
        endDate: { gte: opts.from },
        ...(opts.crewId ? { crewIds: { has: opts.crewId } } : {}),
        ...(opts.userId ? { userId: opts.userId } : {}),
        ...(opts.type ? { type: opts.type } : {}),
      },
      include: eventInclude,
      orderBy: [{ startDate: "asc" }, { startTime: "asc" }, { createdAt: "asc" }],
    }),
    scheduleCrew(actor, companyId),
  ]);
  const names = new Map(crew.map((c) => [c.id, c.name]));
  return rows.map((e) => ({ ...e, crew: e.crewIds.map((id) => names.get(id) ?? "Former crew") }));
}
export type ScheduleEvent = Awaited<ReturnType<typeof scheduleEvents>>[number];

export async function jobEvents(actor: Actor, jobId: string) {
  const job = await remodelJob(actor, jobId);
  const [rows, crew] = await Promise.all([db.jobEvent.findMany({ where: { jobId }, include: eventInclude, orderBy: [{ startDate: "asc" }, { startTime: "asc" }] }), scheduleCrew(actor, job.companyId)]);
  const names = new Map(crew.map((c) => [c.id, c.name]));
  return rows.map((e) => ({ ...e, crew: e.crewIds.map((id) => names.get(id) ?? "Former crew") }));
}

/** Sold jobs with nothing on the schedule yet (DripJobs' "needs scheduling"). */
export async function jobsToSchedule(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  return db.job.findMany({
    where: { companyId, status: { in: ["scheduled", "in_progress", "on_hold"] }, events: { none: {} } },
    select: { id: true, number: true, title: true, status: true, startDate: true, customer: { select: { name: true } } },
    orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }],
    take: 100,
  });
}

/** Open jobs the office can put on the schedule from the calendar's "+ Add to schedule". */
export async function schedulableJobs(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  return db.job.findMany({
    where: { companyId, status: { in: ["estimating", "scheduled", "in_progress", "on_hold"] } },
    select: { id: true, number: true, title: true, customer: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
}
