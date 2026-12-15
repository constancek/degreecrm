// Bulldog's Job Schedule (DripJobs-style): days on a remodel job (crew work, inspections, deliveries, meetings) shown on
// a month / 3-day calendar with crew, user and event-type filters. A record of the plan only: nothing is texted to the
// crew and no one is dispatched from here. The job's planned start/finish widen to cover its events (never shrink).

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { REPEAT_LABEL, REPEAT_RULES, addDays, addMonths, daysBetween, repeatDates } from "@/lib/repeat";
import { db } from "@/lib/db";
import type { JobEventType } from "@/generated/prisma/client";
import { NotFoundError, ValidationError, canWorkIn, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { requireCompany } from "./companies";
import { calendarIdFor } from "./company-calendars";
import { findConflicts, jobEventIntervals } from "./conflicts";
import { dripJobMoved } from "./drips";
import { removeGoogleCopies, syncJobEvent } from "./bulldog-gcal";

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
    /** One of the company's calendars (Settings -> Calendars); empty = none. */
    calendarId: z.string().nullable().optional(),
  })
  .refine((e) => e.endDate >= e.startDate, { message: "The last day can't be before the first", path: ["endDate"] })
  .refine((e) => !(e.startTime && e.endTime && e.startDate === e.endDate && e.endTime <= e.startTime), { message: "The end time should be after the start time", path: ["endTime"] });
export type JobEventInput = z.input<typeof eventInput>;

const repeatInput = z
  .object({ rule: z.enum(REPEAT_RULES), until: ymd })
  .nullable()
  .optional();
export type RepeatInput = z.input<typeof repeatInput>;
/** A repeat can run up to a year past its first day, 100 items at most. */
const MAX_REPEATS = 100;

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

export async function saveJobEvent(actor: Actor, jobId: string, eventId: string | null, raw: JobEventInput, rawRepeat?: RepeatInput) {
  const input = eventInput.parse(raw);
  if (!eventId && rawRepeat && !rawRepeat.until) throw new ValidationError("Pick the day the repeat ends");
  const repeat = eventId ? null : repeatInput.parse(rawRepeat);
  let starts = [input.startDate];
  if (repeat) {
    if (repeat.until <= input.startDate) throw new ValidationError("Repeat until a day after the first day");
    if (repeat.until > addMonths(input.startDate, 12)) throw new ValidationError("A repeat can run for up to a year");
    starts = repeatDates(input.startDate, repeat.rule, repeat.until, MAX_REPEATS + 1);
    if (starts.length > MAX_REPEATS) throw new ValidationError(`That makes more than ${MAX_REPEATS} items; pick an earlier end`);
  }
  const span = daysBetween(input.startDate, input.endDate);
  const job = await remodelJob(actor, jobId);
  const crewIds = [...new Set(input.crewIds)];
  if (crewIds.length) {
    const ok = await db.worker.count({ where: { id: { in: crewIds }, companyIds: { has: job.companyId }, status: { not: "inactive" } } });
    if (ok !== crewIds.length) throw new ValidationError("Pick crew who work for this company");
  }
  if (input.userId && !(await scheduleUsers(actor, job.companyId)).some((u) => u.id === input.userId)) throw new ValidationError("Pick someone who works in this company");
  const calendarId = await calendarIdFor(job.companyId, input.calendarId);
  const saved = await db.$transaction(async (tx) => {
    if (eventId) {
      const old = await tx.jobEvent.findUnique({ where: { id: eventId } });
      if (!old || old.jobId !== jobId) throw new NotFoundError("Schedule item not found");
    }
    // The person in charge gets a copy in Google Calendar (or it's taken out of the last person's).
    const data = { ...input, crewIds, calendarId, syncState: input.userId || eventId ? "pending" : "none" };
    let ev;
    if (eventId) ev = await tx.jobEvent.update({ where: { id: eventId }, data });
    else {
      const seriesId = starts.length > 1 ? randomUUID() : null;
      const made = await tx.jobEvent.createManyAndReturn({
        data: starts.map((d) => ({ ...data, startDate: d, endDate: addDays(d, span), seriesId, jobId, companyId: job.companyId, createdByName: nameOf(actor) })),
      });
      ev = made[0]!;
    }
    // The job's planned dates widen to cover the schedule.
    const all = await tx.jobEvent.findMany({ where: { jobId }, select: { startDate: true, endDate: true } });
    const first = all.reduce((m, e) => (e.startDate < m ? e.startDate : m), all[0]!.startDate);
    const last = all.reduce((m, e) => (e.endDate > m ? e.endDate : m), all[0]!.endDate);
    const startDate = !job.startDate || first < job.startDate ? first : job.startDate;
    const endDate = !job.endDate || last > job.endDate ? last : job.endDate;
    if (startDate !== job.startDate || endDate !== job.endDate) {
      await tx.job.update({ where: { id: jobId }, data: { startDate, endDate } });
      // A first start date moves a Project Accepted card to Project Scheduled (lib/job-stages.ts).
      if (!job.startDate) await dripJobMoved(tx, jobId);
    }
    const what = `${input.title || JOB_EVENT_LABEL[input.type]}, ${range(input)}`;
    const body = eventId ? `Schedule changed: ${what}` : repeat && starts.length > 1 ? `Scheduled: ${what}, ${REPEAT_LABEL[repeat.rule].toLowerCase()} until ${repeat.until} (${starts.length} times)` : `Scheduled: ${what}`;
    await recordActivity(tx, actor, { type: "job_scheduled", jobId, body });
    return ev;
  });
  // Copy to Google now for the first few; the tick does the rest and retries failures.
  const pending = await db.jobEvent.findMany({ where: eventId ? { id: eventId } : { jobId, syncState: "pending" }, select: { id: true }, take: 10 });
  for (const p of pending) await syncJobEvent(p.id);
  return saved;
}

/** Clashes for a schedule item about to be saved (every repeat included): same person in charge or crew. */
export async function jobEventConflicts(eventId: string | null, raw: JobEventInput, rawRepeat?: RepeatInput) {
  const input = eventInput.parse(raw);
  const repeat = eventId ? null : repeatInput.safeParse(rawRepeat).data ?? null;
  const span = daysBetween(input.startDate, input.endDate);
  const starts = repeat && repeat.until > input.startDate ? repeatDates(input.startDate, repeat.rule, repeat.until, MAX_REPEATS) : [input.startDate];
  const intervals = starts.flatMap((d) => jobEventIntervals({ ...input, startDate: d, endDate: addDays(d, span) })).slice(0, 400);
  const ignore = eventId ? [eventId] : [];
  return findConflicts({ intervals, userIds: input.userId ? [input.userId] : [], crewIds: input.crewIds, ignore: { jobEventIds: ignore } });
}

/** Removes one item, or with `andLater` this one and the later items of its repeat. */
export async function deleteJobEvent(actor: Actor, eventId: string, opts: { andLater?: boolean } = {}) {
  const ev = await db.jobEvent.findUnique({ where: { id: eventId } });
  if (!ev || !canWorkIn(actor, ev.companyId)) throw new NotFoundError("Schedule item not found");
  const gone = await db.jobEvent.findMany({
    where: opts.andLater && ev.seriesId ? { seriesId: ev.seriesId, startDate: { gte: ev.startDate } } : { id: eventId },
    select: { googleEventId: true, googleEventOwnerId: true },
  });
  await db.$transaction(async (tx) => {
    if (opts.andLater && ev.seriesId) {
      const { count } = await tx.jobEvent.deleteMany({ where: { seriesId: ev.seriesId, startDate: { gte: ev.startDate } } });
      await recordActivity(tx, actor, { type: "job_scheduled", jobId: ev.jobId, body: `Taken off the schedule: ${ev.title || JOB_EVENT_LABEL[ev.type]}, ${count} repeat${count === 1 ? "" : "s"} from ${ev.startDate}` });
      return;
    }
    await tx.jobEvent.delete({ where: { id: eventId } });
    await recordActivity(tx, actor, { type: "job_scheduled", jobId: ev.jobId, body: `Taken off the schedule: ${ev.title || JOB_EVENT_LABEL[ev.type]}, ${range(ev)}` });
  });
  await removeGoogleCopies(gone.filter((g) => g.googleEventId));
  return { jobId: ev.jobId };
}

const eventInclude = { job: { select: { id: true, number: true, title: true, status: true, totalCents: true, customer: { select: { name: true } }, property: { select: { street: true, city: true } } } }, user: { select: { id: true, name: true } }, calendar: { select: { id: true, name: true, color: true } } } as const;

/** Schedule items that touch [from, to] (YYYY-MM-DD, inclusive), with the filters the page offers. */
export async function scheduleEvents(actor: Actor, companyId: string, opts: { from: string; to: string; crewId?: string; userId?: string; type?: JobEventType; calendarIds?: string[] }) {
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
        // Calendars to show; "none" stands for items on no calendar.
        ...(opts.calendarIds ? { OR: [{ calendarId: { in: opts.calendarIds.filter((c) => c !== "none") } }, ...(opts.calendarIds.includes("none") ? [{ calendarId: null }] : [])] } : {}),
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
