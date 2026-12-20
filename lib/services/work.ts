// What crew did on a job, what else the job cost, its checklist, and paying the crew.
// Paying here is a record: the money itself moves by Zelle, check or cash outside the app.

import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { EXPENSE_CATEGORIES, EXPENSE_LABEL, threshold1099Cents, workLine } from "@/lib/work-labels";
import { formatCents } from "@/lib/money";
import { changeOrderTotals, quoteTotals } from "@/lib/quote-math";
import { PAYOUT_LABEL } from "@/lib/crew-labels";
import { ForbiddenError, NotFoundError, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { requireCompany } from "./companies";
import { logWorker } from "./crew";
import { easternYmd } from "./dispatch";
import { jobLabel, poTotalCents } from "./purchase-orders";

const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const ymd = z.string().trim().refine(isDate, "Pick a date");
const optionalYmd = z.string().trim().refine((v) => !v || isDate(v), "Check the date").transform((v) => v || null);
const money = z.number().int().min(1, "Enter an amount").max(100_000_000, "That amount is too large");

async function findJob(actor: Actor, id: string) {
  const job = await db.job.findUnique({ where: { id } });
  if (!job || !canWorkIn(actor, job.companyId)) throw new NotFoundError("Job not found");
  return job;
}

// ---- Work -----------------------------------------------------------------------------------

const workInput = z
  .object({
    workerId: z.string().min(1, "Pick who did the work"),
    date: ymd,
    payType: z.enum(["day", "hourly", "job"]),
    qty: z.number().min(0, "That can't be negative").max(1000),
    rateCents: money,
    note: z.string().trim().max(500),
  })
  .refine((v) => v.payType === "job" || v.qty > 0, { message: "Enter how many days or hours", path: ["qty"] })
  .refine((v) => v.payType !== "hourly" || v.qty <= 24, { message: "A day has 24 hours. Add one entry per day.", path: ["qty"] });
export type WorkInput = z.input<typeof workInput>;

/** People who can be picked for this company's jobs. */
export async function crewOptions(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const rows = await db.worker.findMany({ where: { companyIds: { has: companyId }, status: { not: "inactive" } }, orderBy: [{ firstName: "asc" }, { lastName: "asc" }], select: { id: true, firstName: true, lastName: true, payType: true, payRateCents: true } });
  return rows.map((w) => ({ id: w.id, name: `${w.firstName} ${w.lastName}`, payType: w.payType, rateCents: w.payRateCents }));
}
export type CrewOption = Awaited<ReturnType<typeof crewOptions>>[number];

export async function logWork(actor: Actor, jobId: string, raw: WorkInput) {
  const input = workInput.parse(raw);
  const job = await findJob(actor, jobId);
  const worker = await db.worker.findUnique({ where: { id: input.workerId } });
  if (!worker || worker.status === "inactive" || !worker.companyIds.includes(job.companyId)) throw new ValidationError("Pick someone on this company's crew");
  const qty = input.payType === "job" ? 1 : input.qty;
  // An employee costs their wage plus the company's burden (payroll taxes, insurance).
  const burdenBps = worker.kind === "employee" ? (await db.company.findUniqueOrThrow({ where: { id: job.companyId }, select: { laborBurdenBps: true } })).laborBurdenBps : 0;
  return db.$transaction(async (tx) => {
    const entry = await tx.workEntry.create({ data: { ...input, qty, burdenBps, amountCents: Math.round((qty * input.rateCents * (10_000 + burdenBps)) / 10_000), jobId, companyId: job.companyId, addedByName: nameOf(actor) } });
    await recordActivity(tx, actor, { type: "work_logged", jobId, body: `${worker.firstName} ${worker.lastName}: ${workLine(entry)}, ${formatCents(entry.amountCents)}` });
    return entry;
  });
}

export async function deleteWork(actor: Actor, id: string) {
  const entry = await db.workEntry.findUnique({ where: { id }, include: { worker: true } });
  if (!entry || !canWorkIn(actor, entry.companyId)) throw new NotFoundError("Entry not found");
  await db.$transaction(async (tx) => {
    // Checked in the delete itself, so a payment recorded at the same moment wins.
    const { count } = await tx.workEntry.deleteMany({ where: { id, paymentId: null } });
    if (!count) throw new ValidationError("That work is already paid. Delete the payment first.");
    await recordActivity(tx, actor, { type: "work_deleted", jobId: entry.jobId, body: `Removed ${entry.worker.firstName} ${entry.worker.lastName}: ${workLine(entry)}` });
  });
  return entry.jobId;
}

// ---- Other costs --------------------------------------------------------------------------------

const expenseInput = z.object({ date: ymd, category: z.enum(EXPENSE_CATEGORIES as [string, ...string[]]), vendor: z.string().trim().max(160), note: z.string().trim().max(500), amountCents: money });
export type ExpenseInput = z.input<typeof expenseInput>;

export async function addExpense(actor: Actor, jobId: string, raw: ExpenseInput) {
  const input = expenseInput.parse(raw);
  const job = await findJob(actor, jobId);
  const company = await db.company.findUniqueOrThrow({ where: { id: job.companyId }, select: { costsFromBooks: true } });
  if (company.costsFromBooks) throw new ValidationError("This company's job costs are entered in Admin Kathy. Put the bill or transaction on this job there.");
  const category = input.category as (typeof EXPENSE_CATEGORIES)[number];
  return db.$transaction(async (tx) => {
    const row = await tx.jobExpense.create({ data: { ...input, category, jobId, companyId: job.companyId, addedByName: nameOf(actor) } });
    await recordActivity(tx, actor, { type: "expense_added", jobId, body: `Cost added: ${EXPENSE_LABEL[category]}${input.vendor ? `, ${input.vendor}` : ""}, ${formatCents(input.amountCents)}` });
    return row;
  });
}

export async function deleteExpense(actor: Actor, id: string) {
  const e = await db.jobExpense.findUnique({ where: { id } });
  if (!e || !canWorkIn(actor, e.companyId)) throw new NotFoundError("Cost not found");
  await db.$transaction(async (tx) => {
    await tx.jobExpense.delete({ where: { id } });
    await recordActivity(tx, actor, { type: "expense_deleted", jobId: e.jobId, body: `Cost removed: ${EXPENSE_LABEL[e.category]}, ${formatCents(e.amountCents)}` });
  });
  return e.jobId;
}

/** What `costSums` needs from a job. */
export const costInclude = {
  purchaseOrders: { include: { items: true } },
  expenses: { orderBy: [{ date: "desc" }, { createdAt: "desc" }] },
  workEntries: { orderBy: [{ date: "desc" }, { createdAt: "desc" }], include: { worker: { select: { firstName: true, lastName: true, kind: true } } } },
  proposal: { select: { signedOptionId: true, selectedOptionId: true, options: { select: { id: true, subtotalCents: true, taxCents: true } } } },
  company: { select: { costingIncludesTax: true, costsFromBooks: true } },
  booksCosts: { orderBy: [{ date: "desc" }, { key: "asc" }] },
  // Bulldog: the sales tax inside the job total comes from its approved proposal and accepted change orders.
  quotes: {
    where: { status: "accepted" },
    select: { taxRateBps: true, depositBps: true, discountCents: true, discountBps: true, acceptedPackageId: true, acceptedOptionIds: true, items: true, packages: true, milestones: true },
  },
  changeOrders: { where: { status: "accepted" }, select: { taxRateBps: true, items: true } },
} satisfies Prisma.JobInclude;

/** Sales tax included in the job's total (Degree: the signed package; Bulldog: approved proposal + accepted change orders). */
export function jobTaxCents(job: Prisma.JobGetPayload<{ include: typeof costInclude }>) {
  const option = job.proposal?.options.find((o) => o.id === (job.proposal!.signedOptionId ?? job.proposal!.selectedOptionId));
  const quoteTax = job.quotes.reduce((s, q) => s + quoteTotals(q, { packageId: q.acceptedPackageId, optionIds: q.acceptedOptionIds }).taxCents, 0);
  const changeTax = job.changeOrders.reduce((s, c) => s + changeOrderTotals(c.items, c.taxRateBps).taxCents, 0);
  return (option?.taxCents ?? 0) + quoteTax + changeTax;
}

/** A job's price against its costs. The company chooses whether the price counts sales tax (Settings -> Job costing). */
/**
 * What a job has cost against its price. With Admin Kathy connected (`costsFromBooks`) the costs are Kathy's (BooksCost: bills,
 * card and bank transactions, payroll hours) and the CRM's purchase orders are only "on order"; otherwise purchase orders, work
 * logs and other costs entered here.
 */
export function costSums(job: Prisma.JobGetPayload<{ include: typeof costInclude }>) {
  const priceCents = Math.max(0, job.totalCents - (job.company.costingIncludesTax ? 0 : jobTaxCents(job)));
  const poCents = job.purchaseOrders.reduce((s, p) => s + poTotalCents(p), 0);
  const fromBooks = job.company.costsFromBooks;
  const books = (pick: (type: string | null) => boolean) => job.booksCosts.filter((c) => pick(c.type)).reduce((s, c) => s + c.amountCents, 0);
  const materialsCents = fromBooks ? books((t) => t === "materials") : poCents;
  const laborCents = fromBooks ? books((t) => t === "labor") : job.workEntries.reduce((s, w) => s + w.amountCents, 0);
  const otherCents = fromBooks ? books((t) => t !== "materials" && t !== "labor") : job.expenses.reduce((s, e) => s + e.amountCents, 0);
  const costCents = materialsCents + laborCents + otherCents;
  return {
    priceCents, materialsCents, laborCents, otherCents, costCents, profitCents: priceCents - costCents,
    marginPercent: priceCents > 0 ? Math.round(((priceCents - costCents) / priceCents) * 100) : null,
    fromBooks,
    /** Ordered on purchase orders, not received yet: coming, not counted (only when the costs come from Kathy, where the bill lands). */
    onOrderCents: fromBooks ? job.purchaseOrders.filter((p) => p.status === "ordered" || p.status === "partial").reduce((s, p) => s + poTotalCents(p), 0) : 0,
  };
}

/** Everything the job has cost so far against its price (with or without sales tax, per the company's setting). */
export async function jobCosts(actor: Actor, jobId: string) {
  await findJob(actor, jobId);
  const job = await db.job.findUniqueOrThrow({
    where: { id: jobId },
    include: costInclude,
  });
  const sums = costSums(job);
  return {
    ...sums,
    unpaidLaborCents: job.workEntries.filter((w) => !w.paymentId && w.worker.kind !== "employee").reduce((s, w) => s + w.amountCents, 0),
    work: job.workEntries.map((w) => ({ id: w.id, date: w.date, who: `${w.worker.firstName} ${w.worker.lastName}`, workerId: w.workerId, line: workLine(w), amountCents: w.amountCents, note: w.note, paid: Boolean(w.paymentId), payroll: w.worker.kind === "employee" })),
    expenses: job.expenses.map((e) => ({ id: e.id, date: e.date, label: EXPENSE_LABEL[e.category], vendor: e.vendor, note: e.note, amountCents: e.amountCents })),
    books: job.booksCosts.map((c) => ({ id: c.id, date: c.date, what: c.what, account: c.account, type: c.type, code: c.code, amountCents: c.amountCents })),
    booksJobId: job.booksJobId,
    booksCostsAt: job.booksCostsAt,
  };
}
export type JobCosts = Awaited<ReturnType<typeof jobCosts>>;

// ---- Checklist -----------------------------------------------------------------------------------

const taskTitle = z.string().trim().min(1, "Type what needs doing").max(200);

export async function listTasks(actor: Actor, jobId: string) {
  await findJob(actor, jobId);
  return db.jobTask.findMany({ where: { jobId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
}

async function appendTasks(jobId: string, rows: { title: string; dueOn?: string | null }[]) {
  const last = await db.jobTask.aggregate({ where: { jobId }, _max: { sortOrder: true } });
  const start = (last._max.sortOrder ?? -1) + 1;
  await db.jobTask.createMany({ data: rows.map((r, i) => ({ jobId, title: r.title, dueOn: r.dueOn ?? null, sortOrder: start + i })) });
}

export async function addTask(actor: Actor, jobId: string, raw: { title: string; dueOn: string }) {
  await findJob(actor, jobId);
  await appendTasks(jobId, [{ title: taskTitle.parse(raw.title), dueOn: optionalYmd.parse(raw.dueOn) }]);
}

async function findTask(actor: Actor, id: string) {
  const t = await db.jobTask.findUnique({ where: { id }, include: { job: { select: { companyId: true } } } });
  if (!t || !canWorkIn(actor, t.job.companyId)) throw new NotFoundError("That item was already removed");
  return t;
}

export async function setTaskDone(actor: Actor, id: string, done: boolean) {
  const t = await findTask(actor, id);
  if (Boolean(t.doneAt) !== done) await db.jobTask.update({ where: { id }, data: done ? { doneAt: new Date(), doneByName: nameOf(actor) } : { doneAt: null, doneByName: "" } });
  return t.jobId;
}

export async function deleteTask(actor: Actor, id: string) {
  const t = await findTask(actor, id);
  await db.jobTask.delete({ where: { id } });
  return t.jobId;
}

export async function listChecklistTemplates(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  return db.checklistTemplate.findMany({ where: { companyId }, orderBy: { name: "asc" }, include: { labels: { orderBy: [{ sortOrder: "asc" }, { name: "asc" }] } } });
}

export type ChecklistTemplateInput = { id?: string; name: string; text: string; jobTitle?: string; jobNotes?: string; materialsBudgetCents?: number; labelIds?: string[] };

/** Creates (no id) or replaces a saved checklist. `text` has one item per line. The job fields make it a job template. */
export async function saveChecklistTemplate(actor: Actor, companyId: string, raw: ChecklistTemplateInput) {
  requireCompany(actor, companyId);
  const name = z.string().trim().min(1, "Give the checklist a name").max(80).parse(raw.name);
  const items = raw.text.split("\n").map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()).filter(Boolean);
  const jobTitle = z.string().trim().max(200, "The job name can be up to 200 characters").parse(raw.jobTitle ?? "");
  const jobNotes = z.string().trim().max(10_000).parse(raw.jobNotes ?? "");
  const materialsBudgetCents = z.number().int().min(0, "The budget can't be negative").max(2_000_000_000).parse(raw.materialsBudgetCents ?? 0);
  const labelIds = [...new Set(raw.labelIds ?? [])];
  if (!items.length && !jobTitle && !jobNotes && !materialsBudgetCents && !labelIds.length) throw new ValidationError("Add at least one item");
  if (items.length > 100) throw new ValidationError("A checklist can have up to 100 items");
  items.forEach((i) => taskTitle.parse(i));
  if (labelIds.length && (await db.jobLabel.count({ where: { id: { in: labelIds }, companyId } })) !== labelIds.length) throw new ValidationError("Pick labels from this company");
  const data = { name, items, jobTitle, jobNotes, materialsBudgetCents };
  const labels = labelIds.map((id) => ({ id }));
  if (!raw.id) return db.checklistTemplate.create({ data: { companyId, ...data, labels: { connect: labels } } });
  const t = await db.checklistTemplate.findFirst({ where: { id: raw.id, companyId } });
  if (!t) throw new NotFoundError("Checklist not found");
  return db.checklistTemplate.update({ where: { id: t.id }, data: { ...data, labels: { set: labels } } });
}

export async function deleteChecklistTemplate(actor: Actor, companyId: string, id: string) {
  requireCompany(actor, companyId);
  await db.checklistTemplate.deleteMany({ where: { id, companyId } });
}

/** Adds the saved items that aren't already on the job. */
export async function applyChecklist(actor: Actor, jobId: string, templateId: string) {
  const job = await findJob(actor, jobId);
  const t = await db.checklistTemplate.findFirst({ where: { id: templateId, companyId: job.companyId } });
  if (!t) throw new NotFoundError("Checklist not found");
  const have = new Set((await db.jobTask.findMany({ where: { jobId }, select: { title: true } })).map((x) => x.title));
  await appendTasks(jobId, t.items.filter((i) => !have.has(i)).map((title) => ({ title })));
}

// ---- Paying the crew ------------------------------------------------------------------------------

const workerRef = { select: { id: true, firstName: true, lastName: true, businessName: true, status: true, w9: { select: { id: true, backupWithholding: true } }, payout: { select: { method: true, handle: true, mailAddress: true, bankName: true, accountLast4: true } } } } as const;

/** Work not paid yet, grouped by person, oldest first. Employees are paid through payroll, not here. */
export async function unpaidWork(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const rows = await db.workEntry.findMany({
    where: { companyId, paymentId: null, worker: { kind: { not: "employee" } } },
    include: { worker: workerRef, job: { select: { title: true, number: true, lead: { select: { customer: { select: { name: true } } } } } } },
    orderBy: [{ date: "asc" }, { createdAt: "asc" }],
  });
  const people = new Map<string, { worker: (typeof rows)[number]["worker"]; totalCents: number; entries: { id: string; date: string; job: string; line: string; note: string; amountCents: number }[] }>();
  for (const r of rows) {
    const p = people.get(r.workerId) ?? { worker: r.worker, totalCents: 0, entries: [] };
    p.totalCents += r.amountCents;
    p.entries.push({ id: r.id, date: r.date, job: jobLabel(r.job), line: workLine(r), note: r.note, amountCents: r.amountCents });
    people.set(r.workerId, p);
  }
  return [...people.values()].sort((a, b) => a.worker.firstName.localeCompare(b.worker.firstName));
}

const paymentInput = z.object({
  workerId: z.string().min(1, "Pick who was paid"),
  entryIds: z.array(z.string()),
  /** Only used when no work is picked (an advance, or payments from before the app). */
  amountCents: z.number().int().min(0).max(100_000_000),
  paidOn: ymd,
  method: z.enum(["zelle", "cashapp", "check", "cash", "direct_deposit"]),
  reference: z.string().trim().max(120),
  note: z.string().trim().max(500),
});
export type PaymentInput = z.input<typeof paymentInput>;

export async function recordCrewPayment(actor: Actor, companyId: string, raw: PaymentInput) {
  requireCompany(actor, companyId);
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can record crew payments");
  const input = paymentInput.parse(raw);
  if (input.paidOn > easternYmd(new Date())) throw new ValidationError("The payment date is in the future");
  const worker = await db.worker.findUnique({ where: { id: input.workerId } });
  if (!worker || !worker.companyIds.includes(companyId)) throw new ValidationError("Pick someone on this company's crew");
  if (worker.kind === "employee") throw new ValidationError("Employees are paid through payroll");
  const ids = [...new Set(input.entryIds)];
  if (!ids.length && !input.amountCents) throw new ValidationError("Pick the work this pays for, or enter an amount");
  const payment = await db.$transaction(async (tx) => {
    const { workerId, paidOn, method, reference, note } = input;
    const p = await tx.crewPayment.create({ data: { companyId, workerId, paidOn, method, reference, note, amountCents: input.amountCents, addedByName: nameOf(actor) } });
    if (!ids.length) return p;
    // Claims the entries in one statement: two people paying at once can't both take the same work.
    const { count } = await tx.workEntry.updateMany({ where: { id: { in: ids }, companyId, workerId, paymentId: null }, data: { paymentId: p.id } });
    if (count !== ids.length) throw new ValidationError("Some of that work was already paid or changed. Reload the page.");
    const sum = await tx.workEntry.aggregate({ where: { paymentId: p.id }, _sum: { amountCents: true } });
    return tx.crewPayment.update({ where: { id: p.id }, data: { amountCents: sum._sum.amountCents ?? 0 } });
  });
  await logWorker(worker.id, nameOf(actor), "Payment recorded", `${formatCents(payment.amountCents, { cents: true })} by ${PAYOUT_LABEL[payment.method]}`);
  return payment;
}

/** Undo: its work goes back to unpaid. */
export async function deleteCrewPayment(actor: Actor, id: string) {
  const p = await db.crewPayment.findUnique({ where: { id } });
  if (!p || !canWorkIn(actor, p.companyId)) throw new NotFoundError("Payment not found");
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can delete crew payments");
  await db.crewPayment.delete({ where: { id } });
  await logWorker(p.workerId, nameOf(actor), "Payment deleted", `${formatCents(p.amountCents, { cents: true })} from ${p.paidOn}`);
}

export async function listCrewPayments(actor: Actor, companyId: string, year: number) {
  requireCompany(actor, companyId);
  return db.crewPayment.findMany({
    where: { companyId, paidOn: { startsWith: `${year}-` } },
    include: { worker: { select: { id: true, firstName: true, lastName: true } }, _count: { select: { entries: true } } },
    orderBy: [{ paidOn: "desc" }, { createdAt: "desc" }],
  });
}

/** What each person was paid in a year, with who needs a 1099-NEC and whose W-9 is missing. */
export async function yearTotals(actor: Actor, companyId: string, year: number) {
  requireCompany(actor, companyId);
  const sums = await db.crewPayment.groupBy({ by: ["workerId"], where: { companyId, paidOn: { startsWith: `${year}-` } }, _sum: { amountCents: true }, _count: true });
  const workers = await db.worker.findMany({ where: { id: { in: sums.map((s) => s.workerId) } }, include: { w9: { select: { legalName: true, businessName: true, taxClass: true, llcClass: true, tinType: true, tinLast4: true, street: true, city: true, state: true, zip: true } } } });
  return sums
    .map((s) => {
      const w = workers.find((x) => x.id === s.workerId)!;
      const totalCents = s._sum.amountCents ?? 0;
      // Payments to corporations generally aren't reported on a 1099-NEC.
      const corporation = w.w9 ? ["c_corp", "s_corp"].includes(w.w9.taxClass) || (w.w9.taxClass === "llc" && ["C", "S"].includes(w.w9.llcClass)) : false;
      return { workerId: w.id, name: `${w.firstName} ${w.lastName}`, totalCents, payments: s._count, w9: w.w9, corporation, needs1099: totalCents >= threshold1099Cents(year) && !corporation };
    })
    .sort((a, b) => b.totalCents - a.totalCents);
}
