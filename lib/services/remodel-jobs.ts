// Remodel (Bulldog) jobs: added by the office, numbered BRG-1001…, no lead or Degree estimate behind them.
// Because there is no lead, none of Degree's texts, pipeline stages, reminders or QuickBooks invoices apply.

import { leadSourceOf } from "@/lib/customer-source";
import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { getBlobStore } from "@/lib/integrations/blob";
import { invoiceSums } from "@/lib/invoice-labels";
import { JOB_STATUS_LABEL, OPEN_ITEM_STATUSES, REMODEL_STATUSES, type RemodelStatus } from "@/lib/job-labels";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import type { Prisma } from "@/generated/prisma/client";
import { ForbiddenError, NotFoundError, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { nextNumber, requireCompany } from "./companies";
import { checkServiceable, getCustomer } from "./customers";
import { findOrCreateCustomer, findOrCreateProperty } from "./leads";
import { easternMidnight, easternYmd } from "./dispatch";
import { poTotalCents } from "./purchase-orders";
import { dripJobMoved } from "./drips";
import { JOB_COLUMN_LABEL, columnStatus, isJobColumn, jobColumn } from "@/lib/job-stages";

const ymd = z
  .string()
  .trim()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Dates must be YYYY-MM-DD")
  .transform((v) => v || null);
const cents = z.number().int().min(0, "Amounts can't be negative").max(2_000_000_000, "That amount is too large");

const remodelJobInput = z
  .object({
    title: z.string().trim().min(1, "Give the job a name").max(200),
    customerName: z.string().trim().max(200),
    customerPhone: z.string().trim().max(40),
    customerEmail: z.string().trim().max(200),
    street: z.string().trim().max(200),
    city: z.string().trim().max(100),
    state: z.string().trim().max(2),
    zip: z.string().trim().max(10),
    status: z.enum(REMODEL_STATUSES),
    contractCents: cents,
    materialsBudgetCents: cents,
    startDate: ymd,
    endDate: ymd,
    notes: z.string().trim().max(10_000),
  })
  .refine((v) => !v.startDate || !v.endDate || v.endDate >= v.startDate, { message: "The finish date is before the start date", path: ["endDate"] });
export type RemodelJobInput = z.input<typeof remodelJobInput>;
type Parsed = z.output<typeof remodelJobInput>;

const include = { customer: true, property: true, company: true } satisfies Prisma.JobInclude;

const jobColumns = (i: Parsed) => ({
  title: i.title,
  status: i.status,
  totalCents: i.contractCents,
  materialsBudgetCents: i.materialsBudgetCents,
  startDate: i.startDate,
  endDate: i.endDate,
  notes: i.notes,
});

async function propertyFor(tx: Tx, customerId: string, i: Parsed) {
  if (!i.street) return null;
  const p = await findOrCreateProperty(tx, customerId, { street: i.street, unit: undefined, city: i.city || undefined, state: i.state || undefined, zip: i.zip || undefined, county: undefined, notes: undefined });
  // Same street, corrected city or ZIP.
  return tx.property.update({ where: { id: p.id }, data: { city: i.city || p.city, state: (i.state || p.state).toUpperCase(), zip: i.zip || p.zip } });
}

async function remodelCompany(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company) throw new ValidationError("Pick a company");
  if (company.kind !== "remodel") throw new ValidationError(`${company.name} jobs start from a signed estimate, not from here`);
  return company;
}

export async function createRemodelJob(actor: Actor, companyId: string, raw: RemodelJobInput, opts: { customerId?: string; templateId?: string } = {}) {
  const input = remodelJobInput.parse(raw);
  const company = await remodelCompany(actor, companyId);
  const template = opts.templateId ? await db.checklistTemplate.findFirst({ where: { id: opts.templateId, companyId: company.id }, include: { labels: { select: { id: true } } } }) : null;
  if (opts.templateId && !template) throw new NotFoundError("That template isn't there any more");
  return db.$transaction(async (tx) => {
    const customer = opts.customerId
      ? await getCustomer(actor, opts.customerId)
      : await findOrCreateCustomer(tx, actor, {
          name: input.customerName || input.title,
          phone: input.customerPhone || undefined,
          email: input.customerEmail || undefined,
          type: "residential",
        });
    await checkServiceable(actor, customer.id);
    const property = await propertyFor(tx, customer.id, input);
    const number = `${company.jobPrefix}-${await nextNumber(tx, `job_${company.id}`)}`;
    const job = await tx.job.create({
      data: { companyId: company.id, number, customerId: customer.id, propertyId: property?.id ?? null, depositCents: 0, ...jobColumns(input), completedAt: input.status === "completed" ? new Date() : null },
      include,
    });
    if (template) {
      if (template.items.length) await tx.jobTask.createMany({ data: template.items.map((title, i) => ({ jobId: job.id, title, sortOrder: i })) });
      if (template.labels.length) await tx.job.update({ where: { id: job.id }, data: { labels: { connect: template.labels } } });
    }
    await recordActivity(tx, actor, { type: "job_created", jobId: job.id, body: template ? `Job ${number} created from ${template.name}` : `Job ${number} created` });
    await dripJobMoved(tx, job.id);
    return job;
  });
}

export async function getRemodelJob(actor: Actor, id: string) {
  const job = await db.job.findFirst({ where: { id, leadId: null }, include });
  if (!job || !job.customer || !canWorkIn(actor, job.companyId)) throw new NotFoundError("Job not found");
  return { ...job, customer: job.customer };
}
export type RemodelJob = Awaited<ReturnType<typeof getRemodelJob>>;

/** Edits the job and its customer's contact details (the customer record is shared, so it changes everywhere). */
export async function updateRemodelJob(actor: Actor, id: string, raw: RemodelJobInput) {
  const input = remodelJobInput.parse(raw);
  const job = await getRemodelJob(actor, id);
  const phone = normalizePhone(input.customerPhone);
  const email = normalizeEmail(input.customerEmail);
  if (input.customerPhone && !phone) throw new ValidationError("Phone number doesn't look like a US number");
  if (input.customerEmail && !email) throw new ValidationError("Email address doesn't look right");
  return db.$transaction(async (tx) => {
    if (phone && phone !== job.customer.phone) {
      const other = await tx.customer.findFirst({ where: { phone, id: { not: job.customer.id } } });
      if (other) throw new ValidationError(`That phone number already belongs to ${other.name}`);
    }
    await tx.customer.update({ where: { id: job.customer.id }, data: { name: input.customerName || job.customer.name, phone, email } });
    const property = await propertyFor(tx, job.customer.id, input);
    const updated = await tx.job.update({
      where: { id },
      data: { ...jobColumns(input), ...(input.status !== job.status ? { jobStage: null } : {}), propertyId: property?.id ?? null, ...(input.status === "completed" ? { completedAt: job.completedAt ?? new Date() } : { completedAt: null }) },
      include,
    });
    // A new status or start date can move the card to another column.
    await dripJobMoved(tx, id);
    const body = input.status !== job.status ? `Status changed to ${JOB_STATUS_LABEL[input.status]}` : "Job details edited";
    await recordActivity(tx, actor, { type: input.status !== job.status ? "job_status" : "job_edited", jobId: id, body });
    return updated;
  });
}

/** The job's step row: move a remodel job to its next status. Same rules and history line as editing the status. */
export async function setRemodelStatus(actor: Actor, id: string, status: RemodelStatus) {
  if (!REMODEL_STATUSES.includes(status)) throw new ValidationError("Unknown status");
  const job = await getRemodelJob(actor, id);
  if (job.status === status) return job;
  return db.$transaction(async (tx) => {
    const updated = await tx.job.update({
      where: { id },
      data: { status, jobStage: null, ...(status === "completed" ? { completedAt: job.completedAt ?? new Date() } : { completedAt: null }) },
      include,
    });
    await recordActivity(tx, actor, { type: "job_status", jobId: id, body: `Status changed to ${JOB_STATUS_LABEL[status]}` });
    await dripJobMoved(tx, id);
    return updated;
  });
}

/** Jobs Pipeline: move a remodel job to a column (sets its status; the three "scheduled" columns also set jobStage). */
export async function setJobColumn(actor: Actor, id: string, column: string) {
  if (!isJobColumn(column) || column === "estimating") throw new ValidationError("Unknown stage");
  const job = await getRemodelJob(actor, id);
  if (actor.kind === "user" && actor.role === "tech") throw new ForbiddenError("Office only");
  if (jobColumn(job) === column) return job;
  const status = columnStatus(column);
  const jobStage = status === "scheduled" ? column : null;
  return db.$transaction(async (tx) => {
    const updated = await tx.job.update({
      where: { id },
      data: { status, jobStage, ...(status === "completed" ? { completedAt: job.completedAt ?? new Date() } : { completedAt: null }) },
      include,
    });
    await recordActivity(tx, actor, { type: "job_status", jobId: id, body: `Moved to ${JOB_COLUMN_LABEL[column]}` });
    await dripJobMoved(tx, id);
    return updated;
  });
}

/**
 * Corrects the day work started and, on a completed job, the day it was finished (Eastern days; reports use the latter).
 * An empty start clears it. The plan (start / end date) and the stage don't change.
 */
export async function setWorkDates(actor: Actor, id: string, raw: { started: string; completed: string }) {
  const job = await getRemodelJob(actor, id);
  if (actor.kind === "user" && actor.role === "tech") throw new ForbiddenError("Office only");
  const today = easternYmd(new Date());
  const at = (day: string, was: Date | null) => {
    if (!day) return null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) throw new ValidationError("That date doesn't look right");
    if (day > today) throw new ValidationError("That day hasn't come yet");
    return was && easternYmd(was) === day ? was : new Date(easternMidnight(day).getTime() + 12 * 3_600_000);
  };
  const startedAt = at(raw.started, job.startedAt);
  const completedAt = job.status === "completed" ? at(raw.completed, job.completedAt) : job.completedAt;
  if (job.status === "completed" && !completedAt) throw new ValidationError("Pick the day it was completed");
  if (raw.started && completedAt && easternYmd(completedAt) < raw.started) throw new ValidationError("It can't be completed before it started");
  return db.$transaction(async (tx) => {
    const updated = await tx.job.update({ where: { id }, data: { startedAt, completedAt }, include });
    await recordActivity(tx, actor, { type: "job_edited", jobId: id, body: `Work dates: started ${raw.started || "not set"}${job.status === "completed" ? `, completed ${raw.completed}` : ""}` });
    return updated;
  });
}

/** Owner only. Takes its purchase orders and history with it. */
export async function deleteRemodelJob(actor: Actor, id: string) {
  const job = await getRemodelJob(actor, id);
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can delete a job");
  if (await db.workEntry.count({ where: { jobId: id } })) throw new ValidationError("This job has crew work logged, which pay records depend on. Set it to Cancelled instead.");
  if (await db.invoice.count({ where: { jobId: id, sentAt: { not: null } } })) throw new ValidationError("This job has invoices the customer was sent. Set it to Cancelled instead.");
  const files = await db.jobFile.findMany({ where: { jobId: id }, select: { blobPath: true } });
  await db.$transaction(async (tx) => {
    await tx.job.delete({ where: { id } });
    await recordActivity(tx, actor, { type: "job_deleted", customerId: job.customer.id, body: `Job ${job.number} ${job.title} deleted` });
  });
  for (const f of files) await getBlobStore().del(f.blobPath).catch(() => undefined);
}

export async function listRemodelJobs(actor: Actor, opts: { companyId: string; filter?: "open" | "all" | RemodelStatus; q?: string }) {
  requireCompany(actor, opts.companyId);
  const filter = opts.filter ?? "open";
  const q = opts.q?.trim();
  const has = (s: string) => ({ contains: s, mode: "insensitive" as const });
  const jobs = await db.job.findMany({
    where: {
      companyId: opts.companyId,
      leadId: null,
      ...(filter === "open" ? { status: { notIn: ["completed", "cancelled"] } } : filter === "all" ? {} : { status: filter }),
      ...(q ? { OR: [{ title: has(q) }, { number: has(q) }, { customer: { name: has(q) } }, { property: { street: has(q) } }] } : {}),
    },
    include: { ...include, purchaseOrders: { include: { items: true } }, labels: { select: { id: true, name: true, color: true }, orderBy: { sortOrder: "asc" } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return jobs.map(({ purchaseOrders, ...job }) => {
    const live = purchaseOrders.filter((p) => p.status !== "cancelled");
    return {
      ...job,
      poCount: live.length,
      committedCents: live.reduce((s, p) => s + poTotalCents(p), 0),
      openItems: live.reduce((n, p) => n + p.items.filter((i) => OPEN_ITEM_STATUSES.includes(i.status)).length, 0),
    };
  });
}

/** Latest entries on a job's timeline. */
export function jobActivity(jobId: string) {
  return db.activity.findMany({ where: { jobId }, orderBy: { createdAt: "desc" }, take: 40, include: { user: { select: { name: true } } } });
}

/**
 * Bulldog's jobs for the Jobs Pipeline and Jobs List: each live job with what it's worth, what's been received, its proposal
 * and newest invoice, and materials still to come. `everything` adds cancelled and archived jobs.
 */
export async function remodelBoard(actor: Actor, companyId: string, today: string, opts: { everything?: boolean } = {}) {
  requireCompany(actor, companyId);
  const jobs = await db.job.findMany({
    where: { companyId, leadId: null, ...(opts.everything ? {} : { status: { not: "cancelled" }, archivedAt: null }) },
    include: {
      customer: { select: { id: true, name: true, email: true, phone: true, notes: true, leadSource: true, ownerId: true, owner: { select: { name: true } }, business: { select: { id: true, legalName: true, dba: true } } } },
      property: { select: { street: true, unit: true, city: true, state: true, zip: true } },
      crew: { select: { id: true, name: true, color: true } },
      assignedTo: { select: { id: true, name: true } },
      deal: { select: { ownerId: true, owner: { select: { name: true } } } },
      quotes: { where: { status: { in: ["accepted", "sent"] } }, orderBy: { createdAt: "desc" }, select: { id: true, number: true, status: true, acceptedAt: true } },
      invoices: { orderBy: { createdAt: "desc" }, include: { items: { select: { qty: true, unitCents: true } }, payments: { select: { amountCents: true, refundedCents: true } }, adjustments: { select: { kind: true, amountCents: true } } } },
      purchaseOrders: { where: { status: { not: "cancelled" } }, include: { items: true } },
      labels: { select: { id: true, name: true, color: true }, orderBy: { sortOrder: "asc" } },
    },
    orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
    take: opts.everything ? 5000 : 500,
  });
  return jobs.map((j) => {
    const sums = j.invoices.map((i) => invoiceSums(i, today));
    const paidCents = sums.reduce((s, x) => s + x.paidCents, 0);
    const invoicedCents = j.invoices.reduce((s, i, n) => s + (i.status === "sent" ? sums[n]!.totalCents : 0), 0);
    const sent = j.invoices.findIndex((i) => i.status === "sent");
    const quote = j.quotes.find((q) => q.status === "accepted") ?? j.quotes[0];
    const onOrderCents = j.purchaseOrders.reduce((s, p) => s + poTotalCents(p), 0);
    const p = j.property;
    return {
      id: j.id,
      number: j.number,
      title: j.title,
      status: j.status,
      column: jobColumn(j),
      crew: j.crew,
      projectManager: j.assignedTo,
      /** The deal's salesperson, else the contact's. */
      salespersonId: j.deal?.ownerId ?? j.customer?.ownerId ?? null,
      salesperson: j.deal?.owner?.name ?? j.customer?.owner?.name ?? "",
      labels: j.labels,
      customer: j.customer && { id: j.customer.id, name: j.customer.name, email: j.customer.email ?? "", phone: j.customer.phone ?? "" },
      business: j.customer?.business ? { id: j.customer.business.id, name: j.customer.business.dba || j.customer.business.legalName } : null,
      /** The approved proposal, else the newest one sent. */
      proposal: quote ? { id: quote.id, number: quote.number, acceptedAt: quote.acceptedAt } : null,
      source: j.customer?.leadSource || leadSourceOf(j.customer?.notes),
      /** The newest invoice that went out, for the card's link. */
      invoice: sent < 0 ? null : { id: j.invoices[sent]!.id, number: j.invoices[sent]!.number, state: sums[sent]!.state },
      street: p?.street ?? null,
      address: p ? [[p.street, p.unit].filter(Boolean).join(" "), p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "",
      startDate: j.startDate,
      endDate: j.endDate,
      totalCents: j.totalCents,
      paidCents,
      invoicedCents,
      balanceCents: Math.max(0, j.totalCents - paidCents),
      itemsToCome: j.purchaseOrders.reduce((n, p) => n + p.items.filter((i) => OPEN_ITEM_STATUSES.includes(i.status)).length, 0),
      onOrderCents,
      materialsBudgetCents: j.materialsBudgetCents,
      overBudget: j.materialsBudgetCents > 0 && onOrderCents > j.materialsBudgetCents,
      stageAt: j.stageAt,
      startedAt: j.startedAt,
      completedAt: j.completedAt,
      archived: !!j.archivedAt,
      updatedAt: j.updatedAt,
      /** Eastern days, for the date filters. */
      createdDay: easternYmd(j.createdAt),
      changedDay: easternYmd(j.updatedAt),
    };
  });
}
