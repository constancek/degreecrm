// Degree's maintenance plans: what's sold, who has one, which visits and bills are due. Bills are recorded by
// hand and nothing is charged or texted from here; booking a visit starts an ordinary lead.

import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { formatYmd } from "@/lib/format";
import { PAY_METHODS } from "@/lib/invoice-labels";
import { formatCents } from "@/lib/money";
import { addMonths, isYmd } from "@/lib/ymd";
import type { PlanBilling } from "@/generated/prisma/enums";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, runsService, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { getCustomer } from "./customers";
import { easternYmd } from "./dispatch";
import { createLead } from "./leads";

const today = () => easternYmd(new Date());
function office(actor: Actor) {
  if (!runsService(actor)) throw new ForbiddenError("You don't have access to service plans");
}

const templateInput = z.object({
  name: z.string().trim().min(1, "Name the plan").max(120),
  description: z.string().trim().max(2000),
  trade: z.enum(["hvac", "plumbing", "electrical"]),
  priceCents: z.number().int().min(1, "Enter a price").max(100_000_000),
  billing: z.enum(["yearly", "monthly"]),
  visitsPerYear: z.number().int("Visits should be a whole number").min(0).max(12, "Up to 12 visits a year"),
  active: z.boolean(),
});
export type TemplateInput = z.input<typeof templateInput>;

export async function listPlanTemplates(actor: Actor) {
  office(actor);
  return db.planTemplate.findMany({ orderBy: [{ active: "desc" }, { name: "asc" }], include: { _count: { select: { plans: { where: { status: "active" } } } } } });
}
/** Customers who already have the plan keep the price and visits they signed up with until it renews. */
export async function savePlanTemplate(actor: Actor, id: string | undefined, raw: TemplateInput) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change what plans cost");
  const data = templateInput.parse(raw);
  return id ? db.planTemplate.update({ where: { id }, data }) : db.planTemplate.create({ data });
}

/** Visits spread evenly over 12 months, and the year's bills. */
export function termSchedule(startsOn: string, t: { billing: PlanBilling; priceCents: number; visitsPerYear: number }) {
  return {
    renewsOn: addMonths(startsOn, 12),
    visits: Array.from({ length: t.visitsPerYear }, (_, i) => addMonths(startsOn, Math.floor((i * 12) / t.visitsPerYear))),
    bills: Array.from({ length: t.billing === "monthly" ? 12 : 1 }, (_, i) => ({ dueOn: addMonths(startsOn, i), amountCents: t.priceCents })),
  };
}
async function addTerm(tx: Tx, planId: string, s: ReturnType<typeof termSchedule>) {
  await tx.planVisit.createMany({ data: s.visits.map((dueOn) => ({ planId, dueOn })) });
  await tx.planBill.createMany({ data: s.bills.map((b) => ({ planId, ...b })) });
}

export async function startPlan(actor: Actor, customerId: string, raw: { templateId: string; propertyId: string; startsOn: string; notes: string }) {
  office(actor);
  const customer = await getCustomer(actor, customerId);
  const t = await db.planTemplate.findFirst({ where: { id: raw.templateId, active: true } });
  if (!t) throw new ValidationError("Pick a plan");
  if (!isYmd(raw.startsOn)) throw new ValidationError("Pick the start date");
  if (!customer.properties.some((p) => p.id === raw.propertyId)) throw new ValidationError("Pick the address the plan covers");
  if (customer.doNotService) throw new ValidationError(`${customer.name} is marked do not service`);
  if (await db.customerPlan.findFirst({ where: { customerId, propertyId: raw.propertyId, templateId: t.id, status: "active" } })) throw new ValidationError("They already have this plan at that address");
  const schedule = termSchedule(raw.startsOn, t);
  return db.$transaction(async (tx) => {
    const plan = await tx.customerPlan.create({
      data: { customerId, propertyId: raw.propertyId, templateId: t.id, name: t.name, trade: t.trade, priceCents: t.priceCents, billing: t.billing, visitsPerYear: t.visitsPerYear, startsOn: raw.startsOn, renewsOn: schedule.renewsOn, notes: raw.notes.trim().slice(0, 2000) },
    });
    await addTerm(tx, plan.id, schedule);
    await recordActivity(tx, actor, { type: "plan_started", customerId, body: `${t.name} started ${formatYmd(raw.startsOn)}, ${formatCents(t.priceCents)} ${t.billing}` });
    return plan;
  });
}

async function load(actor: Actor, id: string) {
  office(actor);
  const plan = await db.customerPlan.findUnique({ where: { id }, include: { template: true, customer: true } });
  if (!plan) throw new NotFoundError("Plan not found");
  return plan;
}

/** Adds the next 12 months at today's template price. Offered once the plan is within 60 days of its end. */
export async function renewPlan(actor: Actor, id: string) {
  const plan = await load(actor, id);
  if (plan.status !== "active") throw new ValidationError("This plan was cancelled. Start a new one instead.");
  if (plan.renewsOn > addMonths(today(), 2)) throw new ValidationError(`This plan is already good until ${formatYmd(plan.renewsOn)}`);
  const t = plan.template ?? plan;
  const schedule = termSchedule(plan.renewsOn, t);
  await db.$transaction(async (tx) => {
    // Matching the old date means two clicks can't add two years.
    const { count } = await tx.customerPlan.updateMany({
      where: { id, renewsOn: plan.renewsOn, status: "active" },
      data: { startsOn: plan.renewsOn, renewsOn: schedule.renewsOn, priceCents: t.priceCents, billing: t.billing, visitsPerYear: t.visitsPerYear },
    });
    if (!count) throw new ValidationError("Someone else just changed this plan. Reload the page.");
    await addTerm(tx, id, schedule);
    await recordActivity(tx, actor, { type: "plan_renewed", customerId: plan.customerId, body: `${plan.name} renewed until ${formatYmd(schedule.renewsOn)}, ${formatCents(t.priceCents)} ${t.billing}` });
  });
}

/** Future bills and visits not booked yet go away; what was already due stays to be collected. */
export async function cancelPlan(actor: Actor, id: string) {
  const plan = await load(actor, id);
  const now = today();
  await db.$transaction(async (tx) => {
    const { count } = await tx.customerPlan.updateMany({ where: { id, status: "active" }, data: { status: "cancelled", cancelledOn: now } });
    if (!count) throw new ValidationError("This plan is already cancelled");
    await tx.planBill.deleteMany({ where: { planId: id, paidOn: null, dueOn: { gt: now } } });
    await tx.planVisit.deleteMany({ where: { planId: id, doneOn: null, leadId: null } });
    await recordActivity(tx, actor, { type: "plan_cancelled", customerId: plan.customerId, body: `${plan.name} cancelled` });
  });
}

/** Starts a lead for a plan visit; it's booked from the lead like any other. */
export async function bookPlanVisit(actor: Actor, visitId: string) {
  office(actor);
  const v = await db.planVisit.findUnique({ where: { id: visitId }, include: { plan: true } });
  if (!v) throw new NotFoundError("Visit not found");
  if (v.doneOn) throw new ValidationError("That visit is already done");
  if (v.leadId) return v.leadId;
  const lead = await createLead(actor, { customerId: v.plan.customerId, propertyId: v.plan.propertyId ?? undefined, title: `${v.plan.name} visit`, trade: v.plan.trade, source: "repeat_customer", notes: `Plan visit due ${formatYmd(v.dueOn)}.` });
  await db.planVisit.update({ where: { id: visitId }, data: { leadId: lead.id } });
  return lead.id;
}

export async function setPlanVisitDone(actor: Actor, visitId: string, done: boolean) {
  office(actor);
  const v = await db.planVisit.findUnique({ where: { id: visitId }, include: { plan: true } });
  if (!v) throw new NotFoundError("Visit not found");
  await db.$transaction(async (tx) => {
    await tx.planVisit.update({ where: { id: visitId }, data: { doneOn: done ? today() : null } });
    await recordActivity(tx, actor, { type: "plan_visit", customerId: v.plan.customerId, body: `${v.plan.name} visit due ${formatYmd(v.dueOn)} marked ${done ? "done" : "not done"}` });
  });
}

/** Scheduler: a plan visit is done once a booked visit on its lead is. */
export async function closePlanVisits() {
  const open = await db.planVisit.findMany({ where: { doneOn: null, lead: { visits: { some: { status: "done" } } } }, select: { id: true, lead: { select: { visits: { where: { status: "done" }, orderBy: { end: "asc" }, take: 1 } } } }, take: 100 });
  for (const v of open) {
    const visit = v.lead!.visits[0]!;
    await db.planVisit.update({ where: { id: v.id }, data: { doneOn: easternYmd(visit.completedAt ?? visit.end) } });
  }
  return open.length;
}

const payInput = z.object({ paidOn: z.string().refine(isYmd, "Pick a date"), method: z.enum(PAY_METHODS as [string, ...string[]]), reference: z.string().trim().max(120) });
export async function recordPlanPayment(actor: Actor, billId: string, raw: z.input<typeof payInput>) {
  office(actor);
  const input = payInput.parse(raw);
  if (input.paidOn > today()) throw new ValidationError("The payment date is in the future");
  const bill = await db.planBill.findUnique({ where: { id: billId }, include: { plan: true } });
  if (!bill) throw new NotFoundError("Bill not found");
  await db.$transaction(async (tx) => {
    const { count } = await tx.planBill.updateMany({ where: { id: billId, paidOn: null }, data: { ...input, method: input.method as (typeof PAY_METHODS)[number] } });
    if (!count) throw new ValidationError("That bill is already paid");
    await recordActivity(tx, actor, { type: "plan_payment", customerId: bill.plan.customerId, body: `${formatCents(bill.amountCents)} received for ${bill.plan.name}, due ${formatYmd(bill.dueOn)}` });
  });
}
export async function undoPlanPayment(actor: Actor, billId: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can remove a payment");
  const bill = await db.planBill.findUnique({ where: { id: billId }, include: { plan: true } });
  if (!bill?.paidOn) throw new NotFoundError("Payment not found");
  await db.$transaction(async (tx) => {
    await tx.planBill.update({ where: { id: billId }, data: { paidOn: null, method: null, reference: "" } });
    await recordActivity(tx, actor, { type: "plan_payment_removed", customerId: bill.plan.customerId, body: `Removed a ${formatCents(bill.amountCents)} payment for ${bill.plan.name}` });
  });
}

export async function customerPlans(actor: Actor, customerId: string) {
  if (!runsService(actor)) return [];
  return db.customerPlan.findMany({
    where: { customerId },
    include: { property: true, visits: { orderBy: { dueOn: "asc" } }, bills: { orderBy: { dueOn: "asc" } } },
    orderBy: [{ status: "asc" }, { startsOn: "desc" }],
  });
}

/** What needs doing: visits due by the end of next month, bills due today or earlier, plans ending within 60 days. */
export async function plansDue(actor: Actor) {
  office(actor);
  const now = today();
  const customer = { select: { id: true, name: true, phone: true } };
  const visitsBy = addMonths(`${now.slice(0, 7)}-01`, 2);
  const [visits, bills, renewals, activePlans] = await Promise.all([
    db.planVisit.findMany({ where: { doneOn: null, dueOn: { lt: visitsBy }, OR: [{ plan: { status: "active" } }, { leadId: { not: null } }] }, include: { plan: { include: { customer, property: true } } }, orderBy: { dueOn: "asc" }, take: 300 }),
    db.planBill.findMany({ where: { paidOn: null, dueOn: { lte: now } }, include: { plan: { include: { customer } } }, orderBy: { dueOn: "asc" }, take: 300 }),
    db.customerPlan.findMany({ where: { status: "active", renewsOn: { lte: addMonths(now, 2) } }, include: { customer }, orderBy: { renewsOn: "asc" }, take: 300 }),
    db.customerPlan.findMany({ where: { status: "active" }, select: { billing: true, priceCents: true } }),
  ]);
  const yearlyCents = activePlans.reduce((s, p) => s + p.priceCents * (p.billing === "monthly" ? 12 : 1), 0);
  return { today: now, visits, bills, renewals, activeCount: activePlans.length, yearlyCents };
}
