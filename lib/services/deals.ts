// Bulldog's sales pipeline: deals from first contact to a won job. Separate from Degree's leads on purpose, so none
// of Degree's texts, stage moves or QuickBooks steps can fire. Nothing here texts or emails anyone.

import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { DEAL_STAGE_LABEL, OPEN_DEAL_STAGES, dealStageIndex } from "@/lib/deal-stages";
import { DealStage as DEAL_STAGE_ENUM, type DealStage } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { incomingDefaults } from "./app-settings";
import { ForbiddenError, NotFoundError, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { nextNumber, requireCompany } from "./companies";
import { checkServiceable, getCustomer } from "./customers";
import { easternMidnight, easternYmd } from "./dispatch";
import { rangeDays, type DateRange, type SalesFilters } from "@/lib/sales-list";
import { calendarIdFor } from "./company-calendars";
import { findConflicts } from "./conflicts";
import { removeGoogleCopies, syncDealAppointment } from "./bulldog-gcal";
import { scheduleUsers } from "./job-schedule";
import { findOrCreateCustomer, findOrCreateProperty } from "./leads";
import { noteCardMoved } from "./automations";
import { flushOutboxSoon } from "./outbox";
import { isEventColor } from "@/lib/appointment-types";
import { dripJobMoved } from "./drips";

const DEAL_STAGES = Object.values(DEAL_STAGE_ENUM);
const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

const cents = z.number().int().min(0, "Amounts can't be negative").max(2_000_000_000, "That amount is too large");

const dealInput = z.object({
  title: z.string().trim().min(1, "Give the deal a name").max(200),
  customerName: z.string().trim().max(200),
  customerPhone: z.string().trim().max(40),
  customerEmail: z.string().trim().max(200),
  street: z.string().trim().max(200),
  city: z.string().trim().max(100),
  state: z.string().trim().max(2),
  zip: z.string().trim().max(10),
  source: z.string().trim().max(200),
  stage: z.enum(OPEN_DEAL_STAGES),
  valueCents: cents,
  notes: z.string().trim().max(10_000),
});
export type DealInput = z.input<typeof dealInput>;

const dealEdit = dealInput.pick({ title: true, source: true, valueCents: true, notes: true }).extend({
  /** The salesperson; left out = unchanged, "" = nobody. */
  ownerId: z.string().trim().max(60).optional(),
});
export type DealEdit = z.input<typeof dealEdit>;

const appointmentInput = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time"),
  /** Minutes; older forms send none (one hour). */
  minutes: z.number().int().min(15, "At least 15 minutes").max(12 * 60, "Up to 12 hours").optional(),
  type: z.string().trim().max(100),
  with: z.string().trim().max(200),
  /** The salesperson (a staff member in this company). Their name fills "with". */
  userId: z.string().nullable().optional(),
  calendarId: z.string().nullable().optional(),
  /** Event colour (lib/appointment-types.ts) and "Appointment Details"; left out = unchanged. */
  color: z.string().refine((c) => c === "" || isEventColor(c), "Pick an event colour").optional(),
  details: z.string().trim().max(5000).optional(),
});

/** Start and end of an appointment from the form, in Eastern time. */
export function appointmentTimes(raw: AppointmentInput) {
  const input = appointmentInput.parse(raw);
  const [h, m] = input.time.split(":").map(Number) as [number, number];
  const start = new Date(easternMidnight(input.date).getTime() + (h * 60 + m) * 60_000);
  return { input, start, end: new Date(start.getTime() + (input.minutes ?? 60) * 60_000) };
}

/** Clashes for an appointment about to be saved: the same salesperson anywhere (both companies, Google). */
export async function appointmentConflicts(dealId: string | null, raw: AppointmentInput) {
  const { input, start, end } = appointmentTimes(raw);
  if (!input.userId) return [];
  return findConflicts({ intervals: [{ start, end }], userIds: [input.userId], crewIds: [], ignore: dealId ? { dealId } : undefined });
}
export type AppointmentInput = z.input<typeof appointmentInput>;

const include = {
  customer: { include: { properties: { orderBy: { createdAt: "asc" } } } },
  property: true,
  job: { select: { id: true, number: true, title: true, status: true, totalCents: true } },
  company: true,
  owner: { select: { id: true, name: true } },
} satisfies Prisma.DealInclude;

/** Salespeople a deal can belong to: the owner and office staff of this company. */
export async function dealOwners(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  return db.user.findMany({ where: { active: true, OR: [{ role: "owner" }, { role: "office", companyIds: { has: companyId } }] }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}
async function checkOwner(companyId: string, ownerId: string) {
  const u = await db.user.findFirst({ where: { id: ownerId, active: true, OR: [{ role: "owner" }, { role: "office", companyIds: { has: companyId } }] } });
  if (!u) throw new ValidationError("Pick a salesperson from the list");
}

/** Board and Sales List filters (lib/sales-list.ts) as a query. `today` = Eastern day the ranges count from. */
export function dealWhere(companyId: string, f: SalesFilters, today: string): Prisma.DealWhereInput {
  const between = (r: DateRange) => {
    const { from, to } = rangeDays(r, today);
    return { gte: easternMidnight(from), lt: easternMidnight(addDays(to, 1)) };
  };
  const has = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const digits = f.q.replace(/\D/g, "");
  return {
    companyId,
    ...(f.archived ? {} : { archivedAt: null }),
    ...(f.owner === "none" ? { ownerId: null } : f.owner ? { ownerId: f.owner } : {}),
    ...(f.label ? { labels: { some: { id: f.label } } } : {}),
    ...((DEAL_STAGES as readonly string[]).includes(f.stage) ? { stage: f.stage as DealStage } : {}),
    ...(f.source ? { source: { equals: f.source, mode: "insensitive" as const } } : {}),
    ...(f.created ? { createdAt: between(f.created) } : {}),
    ...(f.changed ? { updatedAt: between(f.changed) } : {}),
    ...(f.q
      ? { OR: [{ title: has(f.q) }, { customer: { name: has(f.q) } }, { customer: { email: has(f.q) } }, ...(digits.length >= 4 ? [{ customer: { phone: { contains: digits } } }] : [])] }
      : {}),
  };
}

async function remodelCompany(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company || company.kind !== "remodel") throw new ValidationError("The sales pipeline is for the remodeling company");
  return company;
}

async function load(actor: Actor, id: string) {
  const deal = await db.deal.findUnique({ where: { id }, include });
  if (!deal || !canWorkIn(actor, deal.companyId)) throw new NotFoundError("Deal not found");
  return deal;
}

/** A deal's value: its estimate's price while it is one (Estimating) and priced, else the expected value typed in. */
export const dealValue = (d: { valueCents: number; job: { totalCents: number; status: string } | null }) => (d.job?.status === "estimating" && d.job.totalCents > 0 ? d.job.totalCents : d.valueCents);

export async function createDeal(actor: Actor, companyId: string, raw: DealInput, opts: { customerId?: string; pipelineId?: string | null; pipelineStageId?: string | null } = {}) {
  const input = dealInput.parse(raw);
  const company = await remodelCompany(actor, companyId);
  // One of the owner's own pipelines: the stage picked there sets the real stage underneath.
  let placed: { pipelineId: string; customStageId: string | null } | null = null;
  if (opts.pipelineId) {
    const pipe = await db.pipeline.findFirst({ where: { id: opts.pipelineId, companyId, archived: false }, include: { stages: { orderBy: { sortOrder: "asc" } } } });
    if (!pipe) throw new NotFoundError("Pipeline not found");
    const st = opts.pipelineStageId ? pipe.stages.find((x) => x.id === opts.pipelineStageId) : pipe.stages[0];
    if (!st) throw new ValidationError("Pick a stage of that pipeline");
    input.stage = st.after as typeof input.stage;
    placed = { pipelineId: pipe.id, customStageId: st.id };
  }
  if (!opts.customerId && !input.customerName) throw new ValidationError("Who is it for? Enter the customer's name");
  return db.$transaction(async (tx) => {
    const customer = opts.customerId
      ? await getCustomer(actor, opts.customerId)
      : await findOrCreateCustomer(tx, actor, { name: input.customerName, phone: input.customerPhone || undefined, email: input.customerEmail || undefined, type: "residential" });
    await checkServiceable(actor, customer.id);
    const property = input.street
      ? await findOrCreateProperty(tx, customer.id, { street: input.street, unit: undefined, city: input.city || undefined, state: input.state || undefined, zip: input.zip || undefined, county: undefined, notes: undefined })
      : await tx.property.findFirst({ where: { customerId: customer.id }, orderBy: { createdAt: "asc" } });
    // The contact's salesperson, else whoever made it (if they sell).
    const ownerId = customer.ownerId ?? (actor.kind === "user" && actor.role !== "tech" ? actor.id : null);
    const deal = await tx.deal.create({
      data: { ownerId, companyId: company.id, customerId: customer.id, propertyId: property?.id ?? null, title: input.title, stage: input.stage, source: input.source, valueCents: input.valueCents, notes: input.notes, ...placed },
    });
    await recordActivity(tx, actor, { type: "deal_created", dealId: deal.id, customerId: customer.id, body: `New deal: ${deal.title} (${DEAL_STAGE_LABEL[deal.stage]})` });
    await noteCardMoved(tx, { kind: "deal", id: deal.id });
    return deal;
  }).then(async (d) => (await flushOutboxSoon(), d));
}

export async function getDeal(actor: Actor, id: string) {
  const deal = await load(actor, id);
  const activity = await db.activity.findMany({
    where: { OR: [{ dealId: id }, { customerId: deal.customerId, dealId: null, jobId: null, leadId: null, type: "note" }] },
    include: { user: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 300,
  });
  return { ...deal, activity };
}
export type DealView = Awaited<ReturnType<typeof getDeal>>;

/** Open deals for the board (won deals have become jobs and leave it; archived ones too). `filters` narrows it. */
export async function dealBoard(actor: Actor, companyId: string, pipelineId: string | null = null, filters?: SalesFilters) {
  await remodelCompany(actor, companyId);
  const now = new Date();
  const rows = await db.deal.findMany({
    where: { AND: [{ companyId, stage: { not: "won" }, pipelineId, archivedAt: null }, filters ? dealWhere(companyId, { ...filters, archived: false }, easternYmd(now)) : {}] },
    include: { customer: { select: { id: true, name: true } }, property: { select: { street: true } }, job: { select: { id: true, number: true, totalCents: true, status: true } }, labels: { select: { id: true, name: true, color: true }, orderBy: { sortOrder: "asc" } } },
    orderBy: [{ appointmentAt: { sort: "asc", nulls: "last" } }, { updatedAt: "desc" }],
    take: 1000,
  });
  // The appointment date shows red once it has passed.
  return rows.map((d) => ({ ...d, appointmentPast: Boolean(d.appointmentAt && d.appointmentAt < now) }));
}

export async function updateDeal(actor: Actor, id: string, raw: DealEdit) {
  const { ownerId, ...input } = dealEdit.parse(raw);
  const deal = await load(actor, id);
  if (ownerId) await checkOwner(deal.companyId, ownerId);
  return db.$transaction(async (tx) => {
    const row = await tx.deal.update({ where: { id }, data: { ...input, ...(ownerId === undefined ? {} : { ownerId: ownerId || null }) } });
    await recordActivity(tx, actor, { type: "deal_updated", dealId: id, customerId: deal.customerId, body: "Deal details changed" });
    return row;
  });
}

async function setStage(tx: Tx, actor: Actor, deal: { id: string; customerId: string; stage: DealStage; customStageId?: string | null }, stage: DealStage) {
  if (deal.stage === stage) {
    // Back from one of the owner's own columns to the built-in one it sits in.
    if (deal.customStageId) {
      await tx.deal.update({ where: { id: deal.id }, data: { customStageId: null } });
      await recordActivity(tx, actor, { type: "deal_stage", dealId: deal.id, customerId: deal.customerId, body: `Moved to ${DEAL_STAGE_LABEL[stage]}` });
      await noteCardMoved(tx, { kind: "deal", id: deal.id });
    }
    return;
  }
  await tx.deal.update({ where: { id: deal.id }, data: { stage, customStageId: null, ...(stage === "won" ? { wonAt: new Date() } : {}) } });
  await recordActivity(tx, actor, { type: "deal_stage", dealId: deal.id, customerId: deal.customerId, body: `Stage changed to ${DEAL_STAGE_LABEL[stage]}` });
  await noteCardMoved(tx, { kind: "deal", id: deal.id });
}

/** Board "Move": any open stage. Won goes through winDeal, which also makes the job. */
export async function moveDeal(actor: Actor, id: string, stage: DealStage) {
  if (stage === "won") return winDeal(actor, id);
  if (!OPEN_DEAL_STAGES.includes(stage)) throw new ValidationError("Pick a stage");
  const deal = await load(actor, id);
  if (deal.stage === "won") throw new ValidationError("This deal is already a job");
  await db.$transaction((tx) => setStage(tx, actor, deal, stage));
  await flushOutboxSoon();
  return null;
}

/** Moves a deal into one of the owner's own columns (built-in board), or to a stage of its own pipeline (which also sets
 * the stage it counts as). On the built-in board its stage stays; any later stage change takes it out. */
export async function moveDealToCustomStage(actor: Actor, id: string, customStageId: string) {
  const deal = await load(actor, id);
  if (deal.stage === "won") throw new ValidationError("This deal is already a job");
  const col = await db.pipelineStage.findFirst({
    where: { id: customStageId, companyId: deal.companyId, ...(deal.pipelineId ? { board: "pipeline", pipelineId: deal.pipelineId } : { board: "deal" }) },
  });
  if (!col) throw new NotFoundError("That column is gone");
  if (deal.customStageId === col.id) return;
  const stage = deal.pipelineId ? (col.after as DealStage) : deal.stage;
  await db.$transaction(async (tx) => {
    await tx.deal.update({ where: { id }, data: { customStageId: col.id, stage } });
    await recordActivity(tx, actor, { type: "deal_stage", dealId: id, customerId: deal.customerId, body: `Moved to ${col.name}` });
    await noteCardMoved(tx, { kind: "deal", id });
  });
  await flushOutboxSoon();
}

/** Moves an open deal to another pipeline (null = the built-in board). It lands in the first stage counting as its stage. */
export async function moveDealToPipeline(actor: Actor, id: string, pipelineId: string | null) {
  const deal = await load(actor, id);
  if (deal.stage === "won") throw new ValidationError("This deal is already a job");
  if ((deal.pipelineId ?? null) === pipelineId) return;
  const pipe = pipelineId ? await db.pipeline.findFirst({ where: { id: pipelineId, companyId: deal.companyId, archived: false } }) : null;
  if (pipelineId && !pipe) throw new NotFoundError("Pipeline not found");
  await db.$transaction(async (tx) => {
    await tx.deal.update({ where: { id }, data: { pipelineId, customStageId: null } });
    await recordActivity(tx, actor, { type: "deal_stage", dealId: id, customerId: deal.customerId, body: `Moved to the ${pipe?.name ?? "Sales"} pipeline` });
    await noteCardMoved(tx, { kind: "deal", id });
  });
  await flushOutboxSoon();
}

/** The estimate visit. Moves an early deal to Estimate Scheduled. Nothing is texted. */
export async function scheduleDeal(actor: Actor, id: string, raw: AppointmentInput) {
  const { input, start: at, end } = appointmentTimes(raw);
  const deal = await load(actor, id);
  let withName = input.with;
  if (input.userId) {
    const person = (await scheduleUsers(actor, deal.companyId)).find((u) => u.id === input.userId);
    if (!person) throw new ValidationError("Pick someone who works in this company");
    withName = person.name;
  }
  const calendarId = await calendarIdFor(deal.companyId, input.calendarId);
  await db.$transaction(async (tx) => {
    await tx.deal.update({
      where: { id },
      data: {
        appointmentAt: at,
        appointmentEnd: end,
        appointmentType: input.type,
        appointmentWith: withName,
        appointmentUserId: input.userId ?? null,
        appointmentCalendarId: calendarId,
        syncState: "pending",
        ...(input.color !== undefined ? { appointmentColor: input.color } : {}),
        ...(input.details !== undefined ? { appointmentDetails: input.details } : {}),
      },
    });
    await recordActivity(tx, actor, { type: "deal_appointment", dealId: id, customerId: deal.customerId, body: `${input.type || "Appointment"} set for ${new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" }).format(at)}${withName ? ` with ${withName}` : ""}` });
    if (dealStageIndex(deal.stage) < dealStageIndex("estimate_scheduled")) await setStage(tx, actor, deal, "estimate_scheduled");
  });
  await syncDealAppointment(id);
  await flushOutboxSoon();
}

async function newJob(tx: Tx, actor: Actor, deal: Awaited<ReturnType<typeof load>>, status: "estimating" | "scheduled") {
  const number = `${deal.company.jobPrefix}-${await nextNumber(tx, `job_${deal.companyId}`)}`;
  // A lead that came in from a booking form gets the default project manager (Settings -> App defaults).
  const incoming = await tx.appointmentRequest.findUnique({ where: { dealId: deal.id }, select: { id: true } });
  const job = await tx.job.create({
    data: {
      companyId: deal.companyId,
      assignedToId: incoming ? (await incomingDefaults(deal.companyId, tx)).projectManagerId : null,
      number,
      customerId: deal.customerId,
      propertyId: deal.propertyId ?? deal.customer.properties[0]?.id ?? null,
      title: deal.title,
      status,
      totalCents: deal.valueCents,
      depositCents: 0,
      notes: deal.notes,
    },
  });
  await tx.deal.update({ where: { id: deal.id }, data: { jobId: job.id } });
  await recordActivity(tx, actor, { type: "job_created", jobId: job.id, body: `Job ${number} created from the deal "${deal.title}"` });
  await dripJobMoved(tx, job.id);
  return job;
}

/** "Create estimate": a Bulldog job in Estimating, linked to the deal, where the price and scope are written up. */
export async function createDealEstimate(actor: Actor, id: string) {
  const deal = await load(actor, id);
  if (deal.job) throw new ValidationError(`This deal already has its estimate, ${deal.job.number}`);
  if (deal.stage === "won") throw new ValidationError("This deal is already a job");
  await checkServiceable(actor, deal.customerId);
  return db.$transaction(async (tx) => {
    const job = await newJob(tx, actor, deal, "estimating");
    await recordActivity(tx, actor, { type: "deal_estimate", dealId: id, customerId: deal.customerId, body: `Estimate ${job.number} started` });
    if (dealStageIndex(deal.stage) < dealStageIndex("in_draft")) await setStage(tx, actor, deal, "in_draft");
    return job;
  }).then(async (j) => (await flushOutboxSoon(), j));
}

/** Won: the deal becomes a job. Its estimate moves to Scheduled; without one, a new job is made at the deal's value. */
export async function winDeal(actor: Actor, id: string) {
  const deal = await load(actor, id);
  if (deal.stage === "won") throw new ValidationError("This deal is already a job");
  await checkServiceable(actor, deal.customerId);
  return db.$transaction(async (tx) => {
    let jobId = deal.job?.id;
    if (deal.job) {
      if (deal.job.status === "estimating" || deal.job.status === "cancelled") {
        await tx.job.update({ where: { id: deal.job.id }, data: { status: "scheduled", jobStage: null } });
        await recordActivity(tx, actor, { type: "job_status", jobId: deal.job.id, body: "Status changed to Scheduled" });
        await dripJobMoved(tx, deal.job.id);
      }
    } else jobId = (await newJob(tx, actor, deal, "scheduled")).id;
    await setStage(tx, actor, deal, "won");
    return jobId!;
  }).then(async (j) => (await flushOutboxSoon(), j));
}

export async function addDealNote(actor: Actor, id: string, text: string) {
  const body = text.trim();
  if (!body) throw new ValidationError("Write the note first");
  if (body.length > 10_000) throw new ValidationError("That note is too long");
  const deal = await load(actor, id);
  await db.$transaction((tx) => recordActivity(tx, actor, { type: "note", dealId: id, customerId: deal.customerId, body }));
}

/** Owner only. The deal's estimate or job stays. */
export async function deleteDeal(actor: Actor, id: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can delete a deal");
  const deal = await load(actor, id);
  await db.deal.delete({ where: { id } });
  await removeGoogleCopies([deal]);
}

/** Estimates on open deals: they belong on the sales board, not the jobs board, until the deal is won. */
export async function jobsOnOpenDeals(companyId: string) {
  const rows = await db.deal.findMany({ where: { companyId, stage: { not: "won" }, job: { status: "estimating" } }, select: { jobId: true } });
  return new Set(rows.map((r) => r.jobId!));
}

/** DripJobs "Appointments": deals with an appointment, coming up (from the start of today, Eastern) or in the last 60 days. */
/** Appointments that start in [from, to) for the Job Schedule, optionally only on some calendars ("none" = no calendar). */
export async function appointmentsBetween(actor: Actor, companyId: string, from: Date, to: Date, calendarIds?: string[]) {
  requireCompany(actor, companyId);
  return db.deal.findMany({
    where: {
      companyId,
      appointmentAt: { gte: from, lt: to },
      ...(calendarIds ? { OR: [{ appointmentCalendarId: { in: calendarIds.filter((c) => c !== "none") } }, ...(calendarIds.includes("none") ? [{ appointmentCalendarId: null }] : [])] } : {}),
    },
    select: { id: true, title: true, appointmentAt: true, appointmentEnd: true, appointmentType: true, appointmentWith: true, customer: { select: { name: true } }, appointmentCalendar: { select: { id: true, name: true, color: true } } },
    orderBy: { appointmentAt: "asc" },
    take: 500,
  });
}

export async function dealAppointments(actor: Actor, companyId: string, when: "upcoming" | "past", todayStart: Date) {
  requireCompany(actor, companyId);
  const since = new Date(todayStart.getTime() - 60 * 86_400_000);
  return db.deal.findMany({
    where: { companyId, appointmentAt: when === "upcoming" ? { gte: todayStart } : { lt: todayStart, gte: since } },
    include: { customer: { select: { id: true, name: true, phone: true } }, property: { select: { street: true, city: true } } },
    orderBy: { appointmentAt: when === "upcoming" ? "asc" : "desc" },
    take: 300,
  });
}
