// Owner's reports: money in and out, what's owed, sales, job profit. Read-only, worked out from the records each time.

import type { PaymentKind, PaymentMethod } from "@/generated/prisma/enums";
import { db } from "@/lib/db";
import { PAY_METHOD_LABEL, invoiceSums } from "@/lib/invoice-labels";
import { SOURCES } from "@/lib/stages";
import { ForbiddenError, canWorkIn, isOwner, type Actor } from "./actor";
import { addDaysYmd, easternMidnight, easternYmd } from "./dispatch";
import { balanceCents } from "./jobs";
import { jobLabel, poTotalCents } from "./purchase-orders";
import { costInclude, costSums } from "./work";

export type Dates = { from: string; to: string };
const KIND: Record<PaymentKind, string> = { deposit: "Deposit", progress: "Progress payment", final: "Final payment", service_fee: "Service call fee" };
const METHOD: Record<PaymentMethod, string> = { card: "Card", ach: "Bank transfer", check: "Check", cash: "Cash", financing: "Financing", quickbooks_invoice: "QuickBooks invoice", other: "Other" };
const UNPAID_DAYS = [30, 60] as const;

function ownerOnly(actor: Actor) {
  if (!isOwner(actor)) throw new ForbiddenError("Reports are for the owner");
}
const between = (d: Dates) => ({ gte: d.from, lte: d.to });
/** The same days as instants, in Eastern time. */
const instants = (d: Dates) => ({ gte: easternMidnight(d.from), lt: easternMidnight(addDaysYmd(d.to, 1)) });
const sum = <T>(rows: T[], pick: (r: T) => number) => rows.reduce((s, r) => s + pick(r), 0);
const daysLate = (dueOn: string, today: string) => Math.round((Date.parse(today) - Date.parse(dueOn)) / 86_400_000);

/** Every payment received, newest first. */
export async function moneyIn(actor: Actor, companyId: string, d: Dates) {
  ownerOnly(actor);
  const invoices = await db.invoicePayment.findMany({ where: { paidOn: between(d), invoice: { companyId } }, include: { invoice: { include: { job: { include: { customer: true } } } } } });
  const rows = invoices.map((p) => ({ date: p.paidOn, who: p.invoice.job.customer?.name ?? p.invoice.job.title, what: `Invoice ${p.invoice.number}`, method: PAY_METHOD_LABEL[p.method], amountCents: p.amountCents - p.refundedCents }));
  if (companyId === "degree") {
    const who = { select: { title: true, customer: { select: { name: true } } } } as const;
    const [payments, bills] = await Promise.all([
      db.payment.findMany({ where: { status: "succeeded", createdAt: instants(d) }, include: { job: { select: { lead: who } }, proposal: { select: { lead: who } } } }),
      db.planBill.findMany({ where: { paidOn: between(d) }, include: { plan: { include: { customer: { select: { name: true } } } } } }),
    ]);
    for (const p of payments) {
      const lead = p.job?.lead ?? p.proposal?.lead;
      rows.push({ date: easternYmd(p.createdAt), who: lead?.customer.name ?? "", what: lead ? `${KIND[p.kind]}, ${lead.title}` : KIND[p.kind], method: METHOD[p.method], amountCents: p.amountCents });
    }
    for (const b of bills) rows.push({ date: b.paidOn!, who: b.plan.customer.name, what: `Service plan, ${b.plan.name}`, method: b.method ? PAY_METHOD_LABEL[b.method] : "", amountCents: b.amountCents });
  }
  return rows.sort((a, b) => b.date.localeCompare(a.date));
}

/** Costs recorded as paid: purchase orders, crew, other job costs; or, with Admin Kathy connected, the job costs read from Kathy. Overhead isn't in this app. */
async function moneyOut(companyId: string, d: Dates) {
  const company = await db.company.findUnique({ where: { id: companyId }, select: { costsFromBooks: true } });
  if (company?.costsFromBooks) {
    const rows = await db.booksCost.findMany({ where: { companyId, date: between(d) } });
    return rows.map((c) => ({ date: c.date, kind: c.type === "materials" ? ("materials" as const) : c.type === "labor" ? ("crew" as const) : ("other" as const), amountCents: c.amountCents }));
  }
  const [pos, crew, expenses] = await Promise.all([
    db.purchaseOrder.findMany({ where: { companyId, paid: true, paidOn: between(d) }, include: { items: true } }),
    db.crewPayment.findMany({ where: { companyId, paidOn: between(d) } }),
    db.jobExpense.findMany({ where: { companyId, date: between(d) } }),
  ]);
  return [
    ...pos.map((p) => ({ date: p.paidOn!, kind: "materials" as const, amountCents: poTotalCents(p) })),
    ...crew.map((p) => ({ date: p.paidOn, kind: "crew" as const, amountCents: p.amountCents })),
    ...expenses.map((e) => ({ date: e.date, kind: "other" as const, amountCents: e.amountCents })),
  ];
}

export async function moneyReport(actor: Actor, companyId: string, d: Dates) {
  const ins = await moneyIn(actor, companyId, d);
  const outs = await moneyOut(companyId, d);
  const out = (kind: "materials" | "crew" | "other", month?: string) => sum(outs.filter((o) => o.kind === kind && (!month || o.date.startsWith(month))), (o) => o.amountCents);
  const months = [...new Set([...ins, ...outs].map((r) => r.date.slice(0, 7)))].sort().reverse();
  const methods = [...new Set(ins.map((r) => r.method || "Not noted"))];
  return {
    inCents: sum(ins, (r) => r.amountCents),
    outCents: sum(outs, (r) => r.amountCents),
    months: months.map((month) => {
      const inCents = sum(ins.filter((r) => r.date.startsWith(month)), (r) => r.amountCents);
      const [materialsCents, crewCents, otherCents] = [out("materials", month), out("crew", month), out("other", month)];
      return { month, inCents, materialsCents, crewCents, otherCents, leftCents: inCents - materialsCents - crewCents - otherCents };
    }),
    methods: methods.map((method) => ({ method, amountCents: sum(ins.filter((r) => (r.method || "Not noted") === method), (r) => r.amountCents) })).sort((a, b) => b.amountCents - a.amountCents),
  };
}

/** What customers owe today, whatever dates the report covers. Service jobs count from the day the work was finished. */
export async function owedReport(actor: Actor, companyId: string, today = easternYmd(new Date())) {
  ownerOnly(actor);
  const invoices = await db.invoice.findMany({ where: { companyId, status: "sent" }, include: { items: true, payments: true, adjustments: true, job: { include: { customer: true } } } });
  const rows = invoices.map((i) => ({ who: i.job.customer?.name ?? i.job.title, what: `Invoice ${i.number}`, href: `/invoices/${i.id}`, dueOn: i.dueOn, amountCents: invoiceSums(i, today).balanceCents }));
  if (companyId === "degree") {
    const [jobs, bills] = await Promise.all([
      db.job.findMany({ where: { companyId, status: { in: ["completed", "invoiced"] } }, include: { payments: true, lead: { include: { customer: true } } } }),
      db.planBill.findMany({ where: { paidOn: null, dueOn: { lte: today } }, include: { plan: { include: { customer: true } } } }),
    ]);
    for (const j of jobs) rows.push({ who: j.lead?.customer.name ?? "", what: j.title, href: `/jobs/${j.id}`, dueOn: easternYmd(j.completedAt ?? j.updatedAt), amountCents: balanceCents(j) });
    for (const b of bills) rows.push({ who: b.plan.customer.name, what: `Service plan, ${b.plan.name}`, href: `/customers/${b.plan.customerId}`, dueOn: b.dueOn, amountCents: b.amountCents });
  }
  const owed = rows.filter((r) => r.amountCents > 0).map((r) => ({ ...r, daysLate: Math.max(0, daysLate(r.dueOn, today)) })).sort((a, b) => b.daysLate - a.daysLate);
  const bucket = (test: (n: number) => boolean) => sum(owed.filter((r) => test(r.daysLate)), (r) => r.amountCents);
  return {
    rows: owed,
    totalCents: sum(owed, (r) => r.amountCents),
    buckets: [
      { label: "Not late", amountCents: bucket((n) => n === 0) },
      { label: `1 to ${UNPAID_DAYS[0]} days late`, amountCents: bucket((n) => n > 0 && n <= UNPAID_DAYS[0]) },
      { label: `${UNPAID_DAYS[0] + 1} to ${UNPAID_DAYS[1]} days late`, amountCents: bucket((n) => n > UNPAID_DAYS[0] && n <= UNPAID_DAYS[1]) },
      { label: `Over ${UNPAID_DAYS[1]} days late`, amountCents: bucket((n) => n > UNPAID_DAYS[1]) },
    ],
  };
}

/** Finished jobs in the range with what each one made. */
export async function jobReport(actor: Actor, companyId: string, d: Dates) {
  ownerOnly(actor);
  const jobs = await db.job.findMany({
    where: { companyId, status: { not: "cancelled" }, completedAt: instants(d) },
    include: { ...costInclude, customer: { select: { name: true } }, lead: { include: { customer: true } } },
    orderBy: { completedAt: "desc" },
  });
  const rows = jobs.map((j) => ({ id: j.id, number: j.number ?? "", name: jobLabel(j), customer: j.lead?.customer.name ?? j.customer?.name ?? "", finishedOn: easternYmd(j.completedAt!), ...costSums(j) }));
  const priceCents = sum(rows, (r) => r.priceCents);
  const profitCents = sum(rows, (r) => r.profitCents);
  return { rows, priceCents, costCents: priceCents - profitCents, profitCents, marginPercent: priceCents > 0 ? Math.round((profitCents / priceCents) * 100) : null };
}

/**
 * Degree's sales, by the leads that came in during the range: how many got an estimate, how many signed, for how much.
 * A lead counts once however many versions of its estimate went out.
 */
export async function salesReport(actor: Actor, d: Dates) {
  ownerOnly(actor);
  const leads = await db.lead.findMany({
    where: { createdAt: instants(d) },
    select: { source: true, heardFrom: true, stage: true, assignedTo: { select: { name: true } }, proposals: { select: { sentAt: true, signedAt: true, signedOptionId: true, options: { select: { id: true, subtotalCents: true } } } } },
  });
  const facts = leads.map((l) => {
    const signed = l.proposals.filter((p) => p.signedAt);
    return {
      source: SOURCES.find((s) => s.id === l.source)?.label ?? l.source,
      person: l.assignedTo?.name ?? "Nobody assigned",
      heard: l.heardFrom || "Not asked",
      lost: l.stage === "lost" || l.stage === "estimate_declined",
      estimated: l.proposals.some((p) => p.sentAt || p.signedAt),
      sold: signed.length > 0,
      soldCents: sum(signed, (p) => p.options.find((o) => o.id === p.signedOptionId)?.subtotalCents ?? 0),
    };
  });
  const total = (label: string, rows: typeof facts) => {
    const estimates = rows.filter((r) => r.estimated).length;
    const sold = rows.filter((r) => r.sold).length;
    const soldCents = sum(rows, (r) => r.soldCents);
    return { label, leads: rows.length, estimates, sold, lost: rows.filter((r) => r.lost).length, soldCents, averageCents: sold ? Math.round(soldCents / sold) : 0, closePercent: estimates ? Math.round((sold / estimates) * 100) : null };
  };
  const by = (key: "source" | "person" | "heard") => [...new Set(facts.map((f) => f[key]))].map((k) => total(k, facts.filter((f) => f[key] === k))).sort((a, b) => b.soldCents - a.soldCents || b.leads - a.leads);
  const heard = facts.some((f) => f.heard !== "Not asked") ? by("heard") : [];
  return { all: total("All leads", facts), sources: by("source"), people: by("person"), heard };
}
export type SalesRow = Awaited<ReturnType<typeof salesReport>>["all"];

/** Finished visits per tech. */
export async function visitReport(actor: Actor, d: Dates) {
  ownerOnly(actor);
  const visits = await db.visit.findMany({ where: { status: "done", completedAt: instants(d) }, select: { kind: true, tech: { select: { name: true } } } });
  const names = [...new Set(visits.map((v) => v.tech?.name ?? "Nobody assigned"))].sort();
  return names.map((name) => {
    const own = visits.filter((v) => (v.tech?.name ?? "Nobody assigned") === name);
    return { name, estimates: own.filter((v) => v.kind === "estimate").length, jobs: own.filter((v) => v.kind === "job").length };
  });
}

/** Bulldog's new work in the range: jobs added (not just being estimated) and what was billed. */
export async function contractReport(actor: Actor, companyId: string, d: Dates) {
  ownerOnly(actor);
  const [jobs, invoices] = await Promise.all([
    db.job.findMany({ where: { companyId, createdAt: instants(d), status: { notIn: ["estimating", "cancelled"] } }, select: { totalCents: true } }),
    db.invoice.findMany({ where: { companyId, status: "sent", issuedOn: between(d) }, include: { items: true, payments: true, adjustments: true } }),
  ]);
  return { jobs: jobs.length, contractCents: sum(jobs, (j) => j.totalCents), invoices: invoices.length, billedCents: sum(invoices, (i) => invoiceSums(i, d.to).totalCents) };
}

/** The owner, or office staff given "Job costing" in Settings -> Team (read fresh, so taking it away works at once). */
export async function seesJobCosting(actor: Actor, companyId: string) {
  if (isOwner(actor)) return true;
  if (actor.kind !== "user" || !canWorkIn(actor, companyId)) return false;
  return Boolean(await db.user.findFirst({ where: { id: actor.id, active: true, duties: { has: "job_costing" } }, select: { id: true } }));
}

/**
 * DripJobs-style job costing: every live job (scheduled, in progress, on hold) plus jobs finished in the last 90 days,
 * with what it has cost so far against its price, worst margin first. Same numbers as each job's cost card (`costSums`).
 */
export async function jobCosting(actor: Actor, companyId: string, today: string) {
  if (!(await seesJobCosting(actor, companyId))) throw new ForbiddenError("Job costing is for the owner and office staff the owner gave it to");
  const since = new Date(Date.parse(`${today}T12:00:00Z`) - 90 * 86_400_000);
  const jobs = await db.job.findMany({
    where: { companyId, OR: [{ status: { in: ["scheduled", "in_progress", "on_hold"] } }, { status: "completed", completedAt: { gte: since } }] },
    include: { ...costInclude, customer: { select: { name: true } }, lead: { include: { customer: true } } },
    take: 500,
  });
  const rows = jobs
    .map((j) => ({ id: j.id, number: j.number ?? "", name: jobLabel(j), customer: j.lead?.customer.name ?? j.customer?.name ?? "", status: j.status, budgetCents: j.materialsBudgetCents, ...costSums(j) }))
    .sort((a, b) => (a.marginPercent ?? 101) - (b.marginPercent ?? 101));
  const priceCents = sum(rows, (r) => r.priceCents);
  const costCents = sum(rows, (r) => r.costCents);
  return { rows, priceCents, costCents, profitCents: priceCents - costCents, marginPercent: priceCents > 0 ? Math.round(((priceCents - costCents) / priceCents) * 100) : null };
}
