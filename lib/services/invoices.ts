// Remodel customers' invoices: drafts, the private link they see, and the money received.
// Degree's service jobs are invoiced through QuickBooks (quickbooks-*.ts), never from here.

import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { clientUrl } from "@/lib/env";
import { formatYmd } from "@/lib/format";
import { blockedReason, sendTextAs, textClientFor } from "./messaging";
import { INVOICE_STATE_LABEL, PAY_METHODS, PAY_METHOD_LABEL, invoiceSums, type InvoiceState } from "@/lib/invoice-labels";
import { formatCents, lineTotalCents } from "@/lib/money";
import type { Prisma } from "@/generated/prisma/client";
import { ForbiddenError, NotFoundError, SYSTEM, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";
import { flushOutboxSoon } from "./outbox";
import { recordActivity } from "./activity";
import { nextNumber, requireCompany } from "./companies";
import { easternYmd } from "./dispatch";

const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
const ymd = z.string().trim().refine(isDate, "Pick a date");
const cents = z.number().int().min(0, "Amounts can't be negative").max(1_000_000_000, "That amount is too large");
const today = () => easternYmd(new Date());
const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const invoiceLink = (token: string) => `${clientUrl()}/i/${token}`;

const include = {
  items: { orderBy: { sortOrder: "asc" } },
  payments: { orderBy: [{ paidOn: "asc" }, { createdAt: "asc" }] },
  company: true,
  job: { include: { customer: true, property: true } },
} satisfies Prisma.InvoiceInclude;
type Loaded = Prisma.InvoiceGetPayload<{ include: typeof include }>;
const withSums = (inv: Loaded) => ({ ...inv, ...invoiceSums(inv, today()), link: invoiceLink(inv.token) });
export type InvoiceView = ReturnType<typeof withSums>;

export async function getInvoice(actor: Actor, id: string) {
  const inv = await db.invoice.findUnique({ where: { id }, include });
  if (!inv || !canWorkIn(actor, inv.companyId)) throw new NotFoundError("Invoice not found");
  return withSums(inv);
}

export type InvoiceFilter = "unpaid" | "all" | InvoiceState;

export async function listInvoices(actor: Actor, opts: { companyId: string; filter?: InvoiceFilter; q?: string; jobId?: string }) {
  requireCompany(actor, opts.companyId);
  const filter = opts.filter ?? "unpaid";
  const q = opts.q?.trim();
  const has = (s: string) => ({ contains: s, mode: "insensitive" as const });
  const rows = await db.invoice.findMany({
    where: {
      companyId: opts.companyId,
      ...(opts.jobId ? { jobId: opts.jobId } : {}),
      ...(q ? { OR: [{ number: has(q) }, { title: has(q) }, { job: { title: has(q) } }, { job: { number: has(q) } }, { job: { customer: { name: has(q) } } }] } : {}),
    },
    include,
    orderBy: { createdAt: "desc" },
    take: 1000,
  });
  return rows
    .map(withSums)
    .filter((i) => filter === "all" || (filter === "unpaid" ? i.state !== "paid" && i.state !== "void" : filter === "partial" ? i.status === "sent" && i.paidCents > 0 && i.balanceCents > 0 : i.state === filter));
}

/** How much of the contract has been billed and received. */
export function contractSummary(contractCents: number, invoices: Pick<InvoiceView, "status" | "totalCents" | "paidCents">[]) {
  const sent = invoices.filter((i) => i.status === "sent");
  const billedCents = sent.reduce((s, i) => s + i.totalCents, 0);
  const receivedCents = sent.reduce((s, i) => s + i.paidCents, 0);
  return { contractCents, billedCents, receivedCents, owedCents: billedCents - receivedCents, toBillCents: contractCents - billedCents };
}

export async function createInvoice(actor: Actor, jobId: string) {
  const job = await db.job.findUnique({ where: { id: jobId }, include: { company: true } });
  if (!job || !canWorkIn(actor, job.companyId)) throw new NotFoundError("Job not found");
  if (job.company.kind !== "remodel" || job.leadId) throw new ValidationError("Service jobs are invoiced through QuickBooks");
  const issuedOn = today();
  return db.$transaction(async (tx) => {
    const number = `${job.company.jobPrefix}-INV-${await nextNumber(tx, `invoice_${job.companyId}`)}`;
    const inv = await tx.invoice.create({
      data: { companyId: job.companyId, jobId, number, token: randomToken(), title: job.title, issuedOn, dueOn: plusDays(issuedOn, job.company.invoiceDueDays), createdByName: nameOf(actor) },
    });
    await recordActivity(tx, actor, { type: "invoice_created", jobId, body: `Invoice ${number} started` });
    return inv;
  });
}

const invoiceInput = z
  .object({
    title: z.string().trim().max(200),
    issuedOn: ymd,
    dueOn: ymd,
    taxCents: cents,
    notes: z.string().trim().max(4000),
    items: z.array(z.object({ description: z.string().trim().max(1000), details: z.string().trim().max(8000).default(""), qty: z.number().min(0, "Quantity can't be negative").max(1_000_000), unitCents: cents })).max(200, "An invoice can have up to 200 lines"),
  })
  .refine((v) => v.dueOn >= v.issuedOn, { message: "The due date is before the invoice date", path: ["dueOn"] });
export type InvoiceInput = z.input<typeof invoiceInput>;

/** Locks the invoice row, so a payment and an edit can't cross. */
async function lock(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Invoice" WHERE "id" = ${id} FOR UPDATE`;
  return withSums(await tx.invoice.findUniqueOrThrow({ where: { id }, include }));
}

/** `version` is the one the editor loaded: if someone saved since, nothing is written. */
export async function saveInvoice(actor: Actor, id: string, raw: InvoiceInput, version: number) {
  const input = invoiceInput.parse(raw);
  await getInvoice(actor, id);
  if (input.items.some((i) => !i.description && lineTotalCents(i) > 0)) throw new ValidationError("One line has a price but no description");
  const items = input.items.filter((i) => i.description);
  return db.$transaction(async (tx) => {
    const inv = await lock(tx, id);
    if (inv.version !== version) throw new ValidationError("Someone else changed this invoice while you had it open. Reload the page to see their changes.");
    if (inv.status === "void") throw new ValidationError("This invoice is void");
    if (inv.payments.length) throw new ValidationError("This invoice has payments on it, so it can't be changed. Make another invoice for the difference.");
    const { title, issuedOn, dueOn, taxCents, notes } = input;
    const total = items.reduce((s, i) => s + lineTotalCents(i), 0) + taxCents;
    if (inv.status === "sent" && total <= 0) throw new ValidationError("The customer already has this invoice. Void it instead of emptying it.");
    await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
    await tx.invoiceItem.createMany({ data: items.map((i, sortOrder) => ({ ...i, invoiceId: id, sortOrder })) });
    const saved = await tx.invoice.update({ where: { id }, data: { title, issuedOn, dueOn, taxCents, notes, version: { increment: 1 } } });
    if (inv.status === "sent") await recordActivity(tx, actor, { type: "invoice_edited", jobId: inv.jobId, body: `Invoice ${inv.number} changed after sending: ${formatCents(inv.totalCents)} to ${formatCents(total)}` });
    return { version: saved.version };
  });
}

/** Opens the private link to the customer. From here the invoice counts as billed. */
export async function markSent(actor: Actor, id: string) {
  await getInvoice(actor, id);
  return db.$transaction(async (tx) => {
    const inv = await lock(tx, id);
    if (inv.status === "void") throw new ValidationError("This invoice is void");
    if (inv.totalCents <= 0) throw new ValidationError("Add at least one line with a price first");
    if (inv.status === "draft") {
      await tx.invoice.update({ where: { id }, data: { status: "sent", sentAt: new Date() } });
      await recordActivity(tx, actor, { type: "invoice_sent", jobId: inv.jobId, body: `Invoice ${inv.number} for ${formatCents(inv.totalCents)} is ready for the customer` });
    }
    return { link: inv.link };
  });
}

/** Texts the link from the company's own number: the invoice the first time, a reminder once it's out. */
export async function textInvoice(actor: Actor, id: string) {
  const inv = await getInvoice(actor, id);
  const c = inv.job.customer;
  if (inv.status === "void") throw new ValidationError("This invoice is void");
  if (inv.state === "paid") throw new ValidationError("This invoice is already paid");
  if (!c?.phone) throw new ValidationError("This customer has no phone number. Add one on the job, or copy the link.");
  if (c.smsOptOut) throw new ValidationError("This customer asked not to get texts. Copy the link and send it another way.");
  if (!textClientFor(inv.company)) throw new ValidationError(`${inv.company.shortName} has no texting number in Settings yet. Copy the link instead.`);
  const blocked = blockedReason(inv.company, "sms", c.phone);
  if (blocked) throw new ValidationError(blocked);
  const reminder = Boolean(inv.sentAt);
  await markSent(actor, id);
  const owed = formatCents(inv.balanceCents);
  const due = formatYmd(inv.dueOn);
  const content = reminder
    ? `Hi ${c.name.split(" ")[0]}, a reminder from ${inv.company.name}: ${owed} on invoice ${inv.number} ${inv.state === "overdue" ? `was due ${due}` : `is due ${due}`}. ${inv.link}`
    : `Hi ${c.name.split(" ")[0]}, here is your invoice from ${inv.company.name} for ${owed}, due ${due}: ${inv.link}`;
  try {
    await sendTextAs(inv.company, { to: c.phone, content });
  } catch (e) {
    console.error("[invoice text]", e);
    throw new ValidationError("The text didn't go through. Copy the link and send it yourself.");
  }
  if (reminder) await db.invoice.update({ where: { id }, data: { remindedAt: new Date() } });
  await recordActivity(db, actor, { type: "invoice_texted", jobId: inv.jobId, body: `${reminder ? "Reminder for" : "Texted"} invoice ${inv.number}${reminder ? " texted" : ""} to ${c.name}` });
}

const paymentInput = z.object({ amountCents: cents.min(1, "Enter an amount"), paidOn: ymd, method: z.enum(PAY_METHODS as [string, ...string[]]), reference: z.string().trim().max(120) });
export type InvoicePaymentInput = z.input<typeof paymentInput>;

export async function recordInvoicePayment(actor: Actor, id: string, raw: InvoicePaymentInput) {
  const input = paymentInput.parse(raw);
  const method = input.method as (typeof PAY_METHODS)[number];
  if (input.paidOn > today()) throw new ValidationError("The payment date is in the future");
  await getInvoice(actor, id);
  return db.$transaction(async (tx) => {
    const inv = await lock(tx, id);
    if (inv.status !== "sent") throw new ValidationError(inv.status === "void" ? "This invoice is void" : "Send the invoice before recording a payment");
    if (input.amountCents > inv.balanceCents) throw new ValidationError(`Only ${formatCents(inv.balanceCents)} is owed on this invoice`);
    const p = await tx.invoicePayment.create({ data: { ...input, method, invoiceId: id, addedByName: nameOf(actor) } });
    await recordActivity(tx, actor, { type: "invoice_payment", jobId: inv.jobId, body: `${formatCents(input.amountCents)} received on ${inv.number} (${PAY_METHOD_LABEL[method]})` });
    if (input.amountCents === inv.balanceCents) await recordActivity(tx, actor, { type: "invoice_paid", jobId: inv.jobId, body: `Invoice ${inv.number} is paid in full` });
    return p;
  });
}

export async function deleteInvoicePayment(actor: Actor, paymentId: string) {
  const p = await db.invoicePayment.findUnique({ where: { id: paymentId } });
  if (!p) throw new NotFoundError("Payment not found");
  const inv = await getInvoice(actor, p.invoiceId);
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can remove a payment");
  if (p.checkoutId) throw new ValidationError("This was paid online. Refund it instead of removing it.");
  await db.$transaction(async (tx) => {
    await lock(tx, inv.id);
    await tx.invoicePayment.delete({ where: { id: paymentId } });
    await recordActivity(tx, actor, { type: "invoice_payment_removed", jobId: inv.jobId, body: `Removed a ${formatCents(p.amountCents)} payment from ${inv.number}` });
  });
}

/** Sent invoices are never deleted, so the numbering keeps no unexplained gaps. */
export async function voidInvoice(actor: Actor, id: string) {
  await getInvoice(actor, id);
  await db.$transaction(async (tx) => {
    const inv = await lock(tx, id);
    if (inv.status !== "sent") throw new ValidationError(`This invoice is ${INVOICE_STATE_LABEL[inv.state].toLowerCase()}`);
    if (inv.payments.length) throw new ValidationError("Remove its payments before voiding it");
    await tx.invoice.update({ where: { id }, data: { status: "void", voidedAt: new Date() } });
    await recordActivity(tx, actor, { type: "invoice_void", jobId: inv.jobId, body: `Invoice ${inv.number} voided` });
  });
}

export async function deleteDraftInvoice(actor: Actor, id: string) {
  const inv = await getInvoice(actor, id);
  await db.$transaction(async (tx) => {
    const { count } = await tx.invoice.deleteMany({ where: { id, status: "draft" } });
    if (!count) throw new ValidationError("Only drafts can be deleted. Void this one instead.");
    await recordActivity(tx, actor, { type: "invoice_deleted", jobId: inv.jobId, body: `Draft invoice ${inv.number} deleted` });
  });
  return { jobId: inv.jobId };
}

/** What the customer's private link shows. Null for unknown links and drafts. */
export async function invoiceByToken(token: string) {
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  const inv = await db.invoice.findUnique({ where: { token }, include });
  return inv && inv.status !== "draft" ? withSums(inv) : null;
}
/** The first time the customer opens it: stamped, and the office hears about it (bell / notifications). */
export async function markInvoiceViewed(id: string) {
  const first = await db.invoice.updateMany({ where: { id, viewedAt: null }, data: { viewedAt: new Date() } });
  if (!first.count) return;
  const inv = await db.invoice.findUniqueOrThrow({ where: { id }, select: { jobId: true, number: true } });
  await db.$transaction((tx) => recordActivity(tx, SYSTEM("Customer"), { type: "invoice_viewed", jobId: inv.jobId, body: `Customer opened invoice ${inv.number}` }));
  await flushOutboxSoon();
}

export async function saveInvoiceSettings(actor: Actor, companyId: string, raw: { payInstructions: string; invoiceDueDays: number; address?: string }) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change settings");
  const days = raw.invoiceDueDays;
  if (!Number.isInteger(days) || days < 0 || days > 120) throw new ValidationError("Days until due should be a whole number from 0 to 120");
  const address = raw.address === undefined ? undefined : raw.address.replace(/\r/g, "").trim().split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 5).join("\n").slice(0, 300);
  await db.company.update({ where: { id: companyId }, data: { payInstructions: raw.payInstructions.trim().slice(0, 2000), invoiceDueDays: days, ...(address === undefined ? {} : { address }) } });
}
