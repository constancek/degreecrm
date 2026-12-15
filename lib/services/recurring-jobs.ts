// Bulldog's recurring jobs: a job that repeats. The job it was set up on is the first service; the tick makes each next one
// as its own job (same customer, address, name, notes, people and labels) `leadDays` before its date, so it has its own
// invoices, work order and costs. Changing or stopping the repeat never touches jobs already made.

import { z } from "zod";
import { db } from "@/lib/db";
import { JOB_FREQUENCY_KEYS, jobFrequencyLabel, serviceDate } from "@/lib/job-repeat";
import { addDays, daysBetween } from "@/lib/repeat";
import { isYmd } from "@/lib/ymd";
import { ForbiddenError, NotFoundError, SYSTEM, ValidationError, canWorkIn, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { nextNumber } from "./companies";
import { easternYmd } from "./dispatch";
import { dripJobMoved } from "./drips";

const input = z.object({
  frequency: z.enum(JOB_FREQUENCY_KEYS),
  firstOn: z.string().refine(isYmd, "Pick the first service date"),
  /** Last day a service can fall on; empty = until stopped. */
  endsOn: z.string().refine((v) => !v || isYmd(v), "Check the last day").transform((v) => v || null),
  priceCents: z.number().int().min(0, "The price can't be negative").max(2_000_000_000),
  /** How long before its date each job is made. */
  leadDays: z.number().int().min(0).max(90),
});
export type JobRepeatInput = z.input<typeof input>;

async function editable(actor: Actor, jobId: string) {
  const job = await db.job.findFirst({ where: { id: jobId, leadId: null }, include: { company: { select: { kind: true } }, recurring: true } });
  if (!job || !canWorkIn(actor, job.companyId)) throw new NotFoundError("Job not found");
  if (actor.kind === "user" && actor.role === "tech") throw new ForbiddenError("Office only");
  if (job.company.kind !== "remodel") throw new ValidationError("Recurring jobs are for Bulldog");
  return job;
}

/** How a job repeats, the other jobs of the series, and the next date (null = one time, or finished). */
export async function jobRepeat(actor: Actor, jobId: string) {
  const job = await db.job.findFirst({ where: { id: jobId, leadId: null }, select: { companyId: true, recurring: { include: { jobs: { orderBy: { startDate: "asc" }, select: { id: true, number: true, startDate: true, status: true } } } } } });
  if (!job || !canWorkIn(actor, job.companyId)) throw new NotFoundError("Job not found");
  const r = job.recurring;
  if (!r) return null;
  const next = serviceDate(r.firstOn, r.frequency, r.nextIndex);
  return { ...r, nextOn: r.active && (!r.endsOn || next <= r.endsOn) ? next : null };
}

/** Make a job recurring, or change how it repeats. Services already made stay; the next ones follow the new rule. */
export async function setJobRepeat(actor: Actor, jobId: string, raw: JobRepeatInput) {
  const d = input.parse(raw);
  const job = await editable(actor, jobId);
  if (job.status === "cancelled") throw new ValidationError("This job is cancelled");
  if (d.endsOn && d.endsOn < d.firstOn) throw new ValidationError("The last day is before the first service");
  const made = job.recurringId ? await db.job.findMany({ where: { recurringId: job.recurringId }, select: { startDate: true } }) : [];
  const today = easternYmd(new Date());
  // Next = the first service after today and after every service already made; nothing is made for the past.
  const after = [today, d.firstOn, ...(job.recurring ? made.map((m) => m.startDate ?? "") : [])].sort().at(-1)!;
  let nextIndex = 1;
  while (serviceDate(d.firstOn, d.frequency, nextIndex) <= after) if (++nextIndex > 5000) throw new ValidationError("The first service is too long ago");
  if (d.endsOn && serviceDate(d.firstOn, d.frequency, nextIndex) > d.endsOn) throw new ValidationError("No service falls between now and the last day");
  return db.$transaction(async (tx) => {
    const data = { ...d, nextIndex, active: true };
    const r = job.recurringId
      ? await tx.recurringJob.update({ where: { id: job.recurringId }, data })
      : await tx.recurringJob.create({ data: { ...data, companyId: job.companyId, createdByName: actor.kind === "user" ? actor.name : actor.label } });
    if (!job.recurringId) {
      // This job is the first service: it goes on that date unless it already has one.
      await tx.job.update({ where: { id: jobId }, data: { recurringId: r.id, ...(job.startDate ? {} : { startDate: d.firstOn }) } });
      if (!job.startDate) await dripJobMoved(tx, jobId);
    }
    await recordActivity(tx, actor, { type: "job_edited", jobId, body: `Repeats: ${jobFrequencyLabel(d.frequency).toLowerCase()} from ${d.firstOn}${d.endsOn ? ` to ${d.endsOn}` : ""}` });
    return r;
  });
}

/** Back to one time: no more jobs are made. */
export async function stopJobRepeat(actor: Actor, jobId: string) {
  const job = await editable(actor, jobId);
  if (!job.recurring?.active) throw new ValidationError("This job doesn't repeat");
  await db.$transaction(async (tx) => {
    await tx.recurringJob.update({ where: { id: job.recurringId! }, data: { active: false } });
    await recordActivity(tx, actor, { type: "job_edited", jobId, body: "Stopped repeating" });
  });
}

/** Tick: make the jobs whose date is within their lead time. Each is claimed once (nextIndex moves in the same transaction). */
export async function runRecurringJobs(now = new Date()) {
  const today = easternYmd(now);
  const system = SYSTEM("Recurring jobs");
  let count = 0;
  for (const r of await db.recurringJob.findMany({ where: { active: true } })) {
    const on = serviceDate(r.firstOn, r.frequency, r.nextIndex);
    if (r.endsOn && on > r.endsOn) {
      await db.recurringJob.update({ where: { id: r.id }, data: { active: false } });
      continue;
    }
    if (addDays(on, -r.leadDays) > today) continue;
    // The newest service is the pattern, so a changed crew, note or label carries on.
    const last = await db.job.findFirst({
      where: { recurringId: r.id },
      orderBy: [{ startDate: "desc" }, { createdAt: "desc" }],
      include: { company: { select: { jobPrefix: true } }, customer: { select: { doNotService: true } }, labels: { select: { id: true } }, tasks: { orderBy: { sortOrder: "asc" }, select: { title: true, sortOrder: true } } },
    });
    // Every job of the series was deleted or cancelled, or the customer is blocked: stop instead of guessing.
    const live = last && (await db.job.count({ where: { recurringId: r.id, status: { not: "cancelled" } } }));
    if (!last || !live || last.customer?.doNotService) {
      await db.recurringJob.update({ where: { id: r.id }, data: { active: false } });
      continue;
    }
    const days = last.startDate && last.endDate ? Math.max(0, daysBetween(last.startDate, last.endDate)) : 0;
    await db.$transaction(async (tx) => {
      const claim = await tx.recurringJob.updateMany({ where: { id: r.id, active: true, nextIndex: r.nextIndex }, data: { nextIndex: r.nextIndex + 1 } });
      if (!claim.count) return;
      const number = `${last.company.jobPrefix}-${await nextNumber(tx, `job_${r.companyId}`)}`;
      const job = await tx.job.create({
        data: {
          companyId: r.companyId, number, customerId: last.customerId, propertyId: last.propertyId, title: last.title, notes: last.notes, status: "scheduled",
          totalCents: r.priceCents, depositCents: 0, materialsBudgetCents: last.materialsBudgetCents, startDate: on, endDate: last.endDate ? addDays(on, days) : null,
          assignedToId: last.assignedToId, crewId: last.crewId, recurringId: r.id,
          labels: { connect: last.labels }, tasks: { create: last.tasks },
        },
      });
      await recordActivity(tx, system, { type: "job_created", jobId: job.id, body: `Job ${number} created (${jobFrequencyLabel(r.frequency).toLowerCase()}, repeats ${last.number})` });
      await dripJobMoved(tx, job.id, now);
      count++;
    });
  }
  return count;
}
