// Degree recurring work: the same job for a customer on a repeating schedule (e.g. a filter change every 3 months),
// without a plan or billing. Its visits are listed as due; booking one starts an ordinary lead, the same way plan
// visits do. Nothing is texted, booked or charged from here.

import { z } from "zod";
import { db } from "@/lib/db";
import { formatYmd } from "@/lib/format";
import { REPEAT_LABEL, REPEAT_RULES, repeatDates, type RepeatRule } from "@/lib/repeat";
import { addMonths, isYmd } from "@/lib/ymd";
import { ForbiddenError, NotFoundError, ValidationError, runsService, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { checkServiceable, getCustomer } from "./customers";
import { easternYmd } from "./dispatch";
import { createLead } from "./leads";

const today = () => easternYmd(new Date());
const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);
function office(actor: Actor) {
  if (!runsService(actor)) throw new ForbiddenError("You don't have access to recurring work");
}

/** Open-ended work keeps its visits listed this far ahead; the scheduler tops them up. */
const AHEAD_MONTHS = 12;

const workInput = z
  .object({
    title: z.string().trim().min(1, "Say what the work is").max(200),
    trade: z.enum(["hvac", "plumbing", "electrical"]),
    propertyId: z.string().min(1, "Pick an address"),
    rule: z.enum(REPEAT_RULES),
    startsOn: z.string().refine(isYmd, "Pick the first day"),
    endsOn: z.union([z.literal(""), z.string().refine(isYmd, "Pick a real end date")]),
    notes: z.string().trim().max(2000),
  })
  .refine((w) => !w.endsOn || w.endsOn > w.startsOn, { message: "The end should be after the first day", path: ["endsOn"] })
  .refine((w) => !w.endsOn || w.endsOn <= addMonths(w.startsOn, 60), { message: "Pick an end within 5 years, or leave it open", path: ["endsOn"] })
  .refine((w) => !["daily", "weekdays"].includes(w.rule), { message: "Recurring work repeats every week at most", path: ["rule"] });
export type RecurringWorkInput = z.input<typeof workInput>;

/** The due dates a piece of work should have listed through `through` (its end, or 12 months from now). */
function datesThrough(w: { rule: string; startsOn: string; endsOn: string | null }, through: string) {
  const until = w.endsOn && w.endsOn < through ? w.endsOn : through;
  return repeatDates(w.startsOn, w.rule as RepeatRule, until, 400);
}

export async function startRecurringWork(actor: Actor, customerId: string, raw: RecurringWorkInput) {
  office(actor);
  const input = workInput.parse(raw);
  const customer = await getCustomer(actor, customerId);
  await checkServiceable(actor, customerId);
  if (!customer.properties.some((p) => p.id === input.propertyId)) throw new ValidationError("Pick one of the customer's addresses");
  const endsOn = input.endsOn || null;
  const dates = datesThrough({ ...input, endsOn }, addMonths(today(), AHEAD_MONTHS));
  return db.$transaction(async (tx) => {
    const work = await tx.recurringWork.create({ data: { customerId, ...input, endsOn, createdByName: nameOf(actor) } });
    if (dates.length) await tx.recurringVisit.createMany({ data: dates.map((dueOn) => ({ workId: work.id, dueOn })) });
    const how = REPEAT_LABEL[input.rule].toLowerCase();
    await recordActivity(tx, actor, { type: "recurring_started", customerId, body: `Recurring work: ${input.title}, ${how} from ${formatYmd(input.startsOn)}${endsOn ? ` until ${formatYmd(endsOn)}` : ""}` });
    return work;
  });
}

/** Stops it: visits not yet booked or done come off the list. */
export async function stopRecurringWork(actor: Actor, id: string) {
  office(actor);
  const w = await db.recurringWork.findUnique({ where: { id } });
  if (!w) throw new NotFoundError("Recurring work not found");
  await getCustomer(actor, w.customerId);
  if (!w.active) return;
  await db.$transaction(async (tx) => {
    await tx.recurringWork.update({ where: { id }, data: { active: false } });
    await tx.recurringVisit.deleteMany({ where: { workId: id, doneOn: null, leadId: null } });
    await recordActivity(tx, actor, { type: "recurring_stopped", customerId: w.customerId, body: `Recurring work stopped: ${w.title}` });
  });
}

async function loadVisit(actor: Actor, visitId: string) {
  office(actor);
  const v = await db.recurringVisit.findUnique({ where: { id: visitId }, include: { work: true } });
  if (!v) throw new NotFoundError("Visit not found");
  return v;
}

/** Starts a lead for a due visit; the time is booked from the lead like any other. */
export async function bookRecurringVisit(actor: Actor, visitId: string) {
  const v = await loadVisit(actor, visitId);
  if (v.doneOn) throw new ValidationError("That visit is already done");
  if (v.skipped) throw new ValidationError("That visit was skipped");
  if (v.leadId) return v.leadId;
  const lead = await createLead(actor, {
    customerId: v.work.customerId,
    propertyId: v.work.propertyId ?? undefined,
    title: v.work.title,
    trade: v.work.trade,
    source: "repeat_customer",
    notes: `Recurring work (${REPEAT_LABEL[v.work.rule as RepeatRule].toLowerCase()}), due ${formatYmd(v.dueOn)}.`,
  });
  await db.recurringVisit.update({ where: { id: visitId }, data: { leadId: lead.id } });
  return lead.id;
}

/** done: mark done today / not done; skip: take one date off without stopping the rest. */
export async function setRecurringVisit(actor: Actor, visitId: string, change: "done" | "not_done" | "skip" | "unskip") {
  const v = await loadVisit(actor, visitId);
  if (change === "skip" && (v.doneOn || v.leadId)) throw new ValidationError("A booked or done visit can't be skipped");
  const data = change === "done" ? { doneOn: today(), skipped: false } : change === "not_done" ? { doneOn: null } : { skipped: change === "skip" };
  const words = { done: "marked done", not_done: "marked not done", skip: "skipped", unskip: "back on the list" }[change];
  await db.$transaction(async (tx) => {
    await tx.recurringVisit.update({ where: { id: visitId }, data });
    await recordActivity(tx, actor, { type: "recurring_visit", customerId: v.work.customerId, body: `${v.work.title} due ${formatYmd(v.dueOn)} ${words}` });
  });
}

export async function customerRecurringWork(actor: Actor, customerId: string) {
  if (!runsService(actor)) return [];
  return db.recurringWork.findMany({
    where: { customerId },
    include: { property: true, visits: { orderBy: { dueOn: "asc" } } },
    orderBy: [{ active: "desc" }, { createdAt: "desc" }],
  });
}

/** Visits due by the end of next month that aren't done or skipped (booked ones stay until done). */
export async function recurringDue(actor: Actor) {
  office(actor);
  const by = addMonths(`${today().slice(0, 7)}-01`, 2);
  return db.recurringVisit.findMany({
    where: { doneOn: null, skipped: false, dueOn: { lt: by }, OR: [{ work: { active: true } }, { leadId: { not: null } }] },
    include: { work: { include: { customer: { select: { id: true, name: true } }, property: true } } },
    orderBy: { dueOn: "asc" },
    take: 300,
  });
}

/** Scheduler: a visit is done once a booked visit on its lead is; open-ended work gets its next 12 months listed. Returns rows changed. */
export async function tickRecurringWork() {
  const open = await db.recurringVisit.findMany({
    where: { doneOn: null, lead: { visits: { some: { status: "done" } } } },
    select: { id: true, lead: { select: { visits: { where: { status: "done" }, orderBy: { end: "asc" }, take: 1 } } } },
    take: 100,
  });
  for (const v of open) {
    const visit = v.lead!.visits[0]!;
    await db.recurringVisit.update({ where: { id: v.id }, data: { doneOn: easternYmd(visit.completedAt ?? visit.end) } });
  }
  const through = addMonths(today(), AHEAD_MONTHS);
  const ongoing = await db.recurringWork.findMany({ where: { active: true, OR: [{ endsOn: null }, { endsOn: { gt: today() } }] }, include: { visits: { orderBy: { dueOn: "desc" }, take: 1, select: { dueOn: true } } }, take: 500 });
  let added = 0;
  for (const w of ongoing) {
    const last = w.visits[0]?.dueOn ?? "";
    const missing = datesThrough(w, through).filter((d) => d > last);
    if (missing.length) {
      const { count } = await db.recurringVisit.createMany({ data: missing.map((dueOn) => ({ workId: w.id, dueOn })), skipDuplicates: true });
      added += count;
    }
  }
  return open.length + added;
}
