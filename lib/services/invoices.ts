// Remodel customers' invoices: drafts, the private link they see, and the money received.
// Degree's service jobs are invoiced through QuickBooks (quickbooks-*.ts), never from here.

import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { clientUrl } from "@/lib/env";
import { getBlobStore } from "@/lib/integrations/blob";
import { formatYmd } from "@/lib/format";
import { blockedReason, sendTextAs, textClientFor } from "./messaging";
import { ADJUSTMENT_KINDS, ADJUSTMENT_LABEL, INVOICE_STATE_LABEL, PAY_METHODS, PAY_METHOD_LABEL, invoiceSums, lineTaxCents, type AdjustmentKind, type InvoiceState } from "@/lib/invoice-labels";
import { formatCents, lineTotalCents } from "@/lib/money";
import type { Prisma } from "@/generated/prisma/client";
import { ForbiddenError, NotFoundError, SYSTEM, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";
import { flushOutboxSoon } from "./outbox";
import { recordActivity } from "./activity";
import { nextNumber, requireCompany } from "./companies";
import type { RemodelJobInput } from "./remodel-jobs";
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
  adjustments: { orderBy: { createdAt: "asc" } },
  files: { orderBy: { createdAt: "asc" } },
  salesperson: { select: { id: true, name: true, email: true, phone: true } },
  property: true,
  company: true,
  job: { include: { customer: true, property: true } },
} satisfies Prisma.InvoiceInclude;
type Loaded = Prisma.InvoiceGetPayload<{ include: typeof include }>;
/** The customer said they'd pay another way and nothing has come in since. */
const waitingOffline = (inv: Loaded) => {
  const at = inv.offlineRequestedAt;
  return Boolean(at && inv.status === "sent" && invoiceSums(inv, today()).balanceCents > 0 && !inv.payments.some((p) => p.createdAt >= at));
};
/** `site` = the address the invoice is for: its own pick, else the job's. */
const withSums = (inv: Loaded) => ({ ...inv, ...invoiceSums(inv, today()), offlineRequested: waitingOffline(inv), site: inv.property ?? inv.job.property, link: invoiceLink(inv.token) });
export type InvoiceView = ReturnType<typeof withSums>;

export async function getInvoice(actor: Actor, id: string) {
  const inv = await db.invoice.findUnique({ where: { id }, include });
  if (!inv || !canWorkIn(actor, inv.companyId)) throw new NotFoundError("Invoice not found");
  return withSums(inv);
}

/** The same customer's other sent invoices with this company that still have a balance, oldest first (for the PDF). */
export async function otherOpenInvoices(invoiceId: string) {
  const inv = await db.invoice.findUnique({ where: { id: invoiceId }, select: { companyId: true, job: { select: { customerId: true } } } });
  if (!inv?.job.customerId) return [];
  const rows = await db.invoice.findMany({ where: { id: { not: invoiceId }, companyId: inv.companyId, status: "sent", job: { customerId: inv.job.customerId } }, include, orderBy: { dueOn: "asc" } });
  return rows.map(withSums).filter((r) => r.balanceCents > 0).map((r) => ({ id: r.id, number: r.number, title: r.title || r.job.title, dueOn: r.dueOn, balanceCents: r.balanceCents }));
}

export type InvoiceFilter = "unpaid" | "all" | "offline" | InvoiceState;
/** DripJobs' amount filter: Amount / Paid / Balance, =, < or >. */
export type AmountFilter = { field: "amount" | "paid" | "balance"; op: "eq" | "lt" | "gt"; cents: number };

export async function listInvoices(actor: Actor, opts: { companyId: string; filter?: InvoiceFilter; q?: string; jobId?: string; amount?: AmountFilter }) {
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
    .filter((i) => filter === "all" || (filter === "offline" ? i.offlineRequested : filter === "unpaid" ? i.state !== "paid" && i.state !== "void" : filter === "partial" ? i.status === "sent" && i.paidCents > 0 && i.balanceCents > 0 : i.state === filter))
    .filter((i) => {
      const a = opts.amount;
      if (!a) return true;
      const v = a.field === "amount" ? i.totalCents : a.field === "paid" ? i.paidCents : i.balanceCents;
      return a.op === "eq" ? v === a.cents : a.op === "lt" ? v < a.cents : v > a.cents;
    });
}

/** Receive Payment from the list: sent invoices with something owed. */
export async function invoicesToReceive(actor: Actor, companyId: string) {
  const rows = await listInvoices(actor, { companyId, filter: "unpaid" });
  return rows.filter((i) => i.status === "sent" && i.balanceCents > 0).map((i) => ({ id: i.id, number: i.number, customer: i.job.customer?.name ?? i.job.title, balanceCents: i.balanceCents, email: i.job.customer?.email ?? null, phone: i.job.customer?.phone ?? null }));
}

/** Export Invoices: the rows of the list as filtered (lib/csv.ts turns them into a file). */
export async function invoiceExportRows(actor: Actor, opts: Parameters<typeof listInvoices>[1]) {
  const rows = await listInvoices(actor, opts);
  const d = (c: number) => (c / 100).toFixed(2);
  return [
    ["Invoice", "Status", "Customer", "Job", "Title", "Date", "Due", "Amount", "Paid", "Balance", "Salesperson"],
    ...rows.map((i) => [i.number, INVOICE_STATE_LABEL[i.state], i.job.customer?.name ?? "", i.job.number ?? "", i.title, i.issuedOn, i.dueOn, d(i.totalCents), d(i.paidCents), d(i.status === "sent" ? i.balanceCents : 0), i.salesperson?.name ?? ""]),
  ];
}

/** Jobs a new invoice can go on (not cancelled), newest first. */
export async function invoiceJobChoices(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const jobs = await db.job.findMany({ where: { companyId, leadId: null, status: { not: "cancelled" } }, orderBy: { createdAt: "desc" }, take: 300, select: { id: true, number: true, title: true, customer: { select: { name: true } } } });
  return jobs.map((j) => ({ id: j.id, label: [j.number, j.title, j.customer?.name].filter(Boolean).join(", ") }));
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

/** New Invoice from the list: an open job of the company, or a new customer + job made in the same step. */
export async function createInvoiceWithJob(actor: Actor, companyId: string, raw: { jobId?: string; job?: RemodelJobInput; salespersonId?: string | null }) {
  requireCompany(actor, companyId);
  if (raw.salespersonId && !(await invoiceSalespeople(actor, companyId)).some((u) => u.id === raw.salespersonId)) throw new ValidationError("Pick someone who works in this company");
  let jobId = raw.jobId;
  if (jobId) {
    const job = await db.job.findUnique({ where: { id: jobId }, select: { companyId: true } });
    if (!job || job.companyId !== companyId) throw new NotFoundError("Job not found");
  } else {
    if (!raw.job) throw new ValidationError("Pick a job, or fill in the new job");
    const { createRemodelJob } = await import("./remodel-jobs");
    jobId = (await createRemodelJob(actor, companyId, raw.job)).id;
  }
  const inv = await createInvoice(actor, jobId);
  if (raw.salespersonId) await db.invoice.update({ where: { id: inv.id }, data: { salespersonId: raw.salespersonId } });
  return inv;
}

const invoiceInput = z
  .object({
    title: z.string().trim().max(200),
    issuedOn: ymd,
    dueOn: ymd,
    taxCents: cents,
    /** Tax rate in basis points (825 = 8.25%) on the taxable lines; null = `taxCents` as typed. */
    taxBps: z.number().int().min(0, "The tax rate can't be negative").max(2_500, "The tax rate is over 25%").nullable().default(null),
    notes: z.string().trim().max(4000),
    items: z
      .array(z.object({ description: z.string().trim().max(1000), details: z.string().trim().max(8000).default(""), qty: z.number().min(0, "Quantity can't be negative").max(1_000_000), unitCents: cents, taxable: z.boolean().default(true) }))
      .max(200, "An invoice can have up to 200 lines"),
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
    const { title, issuedOn, dueOn, taxBps, notes } = input;
    // With a rate the tax is worked out here from the taxable lines; the typed amount is ignored.
    const taxCents = taxBps == null ? input.taxCents : lineTaxCents(items, taxBps);
    const total = items.reduce((s, i) => s + lineTotalCents(i), 0) + taxCents + inv.lateFeeCents - inv.discountCents;
    if (inv.status === "sent" && total <= 0) throw new ValidationError("The customer already has this invoice. Void it instead of emptying it.");
    if (inv.discountCents > 0 && total < 0) throw new ValidationError("The discounts on this invoice are more than its new total. Remove a discount first.");
    await tx.invoiceItem.deleteMany({ where: { invoiceId: id } });
    await tx.invoiceItem.createMany({ data: items.map((i, sortOrder) => ({ ...i, invoiceId: id, sortOrder })) });
    const saved = await tx.invoice.update({ where: { id }, data: { title, issuedOn, dueOn, taxCents, taxBps, notes, version: { increment: 1 } } });
    if (inv.status === "sent") await recordActivity(tx, actor, { type: "invoice_edited", jobId: inv.jobId, body: `Invoice ${inv.number} changed after sending: ${formatCents(inv.totalCents)} to ${formatCents(total)}` });
    return { version: saved.version };
  });
}

const detailsInput = z.object({
  number: z
    .string()
    .trim()
    .min(1, "The invoice needs a number")
    .max(40, "Keep the number under 40 characters")
    .regex(/^[\w#./ -]+$/, "Use letters, numbers, spaces and - # . / only"),
  salespersonId: z.string().nullable(),
  propertyId: z.string().nullable(),
  quantityOnly: z.boolean().optional(),
});
export type InvoiceDetailsInput = z.input<typeof detailsInput>;

/** Number, salesperson and address (DripJobs lets these change after payments; so do we, until it's void). */
export async function saveInvoiceDetails(actor: Actor, id: string, raw: InvoiceDetailsInput) {
  const input = detailsInput.parse(raw);
  const inv = await getInvoice(actor, id);
  if (inv.status === "void") throw new ValidationError("This invoice is void");
  if (input.salespersonId && !(await invoiceSalespeople(actor, inv.companyId)).some((u) => u.id === input.salespersonId)) throw new ValidationError("Pick someone who works in this company");
  let propertyId = input.propertyId;
  if (propertyId) {
    const prop = await db.property.findUnique({ where: { id: propertyId } });
    if (!prop || prop.customerId !== inv.job.customerId) throw new ValidationError("Pick one of this customer's addresses");
    if (propertyId === inv.job.propertyId) propertyId = null;
  }
  if (input.number !== inv.number && (await db.invoice.findUnique({ where: { number: input.number }, select: { id: true } }))) throw new ValidationError(`Another invoice already has the number ${input.number}`);
  await db.$transaction(async (tx) => {
    await lock(tx, id);
    await tx.invoice.update({ where: { id }, data: { number: input.number, salespersonId: input.salespersonId, propertyId, ...(input.quantityOnly === undefined ? {} : { quantityOnly: input.quantityOnly }), version: { increment: 1 } } });
    if (input.number !== inv.number) await recordActivity(tx, actor, { type: "invoice_edited", jobId: inv.jobId, body: `Invoice ${inv.number} renumbered to ${input.number}` });
  });
}

/** The office's own note on the invoice; never on the customer's page or the PDF. */
export async function saveInvoiceNote(actor: Actor, id: string, raw: string) {
  const companyNote = z.string().trim().max(10_000, "That note is too long").parse(raw);
  await getInvoice(actor, id);
  await db.invoice.update({ where: { id }, data: { companyNote } });
}

// ---------- attachments ----------

/** Server actions accept up to 4 MB (next.config.ts). */
const MAX_FILE = 4 * 1024 * 1024;
const FILE_TYPES = /^(image\/(png|jpeg|gif|webp|heic|heif)|application\/pdf)$/;

/** A photo or PDF on the invoice. Payments don't matter: the amounts stay as they are. */
export async function addInvoiceFile(actor: Actor, id: string, file: { name: string; type: string; bytes: Buffer }) {
  if (!file.bytes.length) throw new ValidationError("Pick a file");
  if (file.bytes.length > MAX_FILE) throw new ValidationError("Files can be up to 4 MB");
  if (!FILE_TYPES.test(file.type)) throw new ValidationError("Photos and PDFs only");
  const inv = await getInvoice(actor, id);
  if (inv.status === "void") throw new ValidationError("This invoice is void");
  const blobPath = `invoices/${id}/${randomToken(8)}-${file.name.replace(/[^\w.-]+/g, "_").slice(-80)}`;
  await getBlobStore().put(blobPath, file.bytes, file.type);
  await db.$transaction(async (tx) => {
    await tx.invoiceFile.create({ data: { invoiceId: id, name: file.name.slice(0, 200), blobPath, contentType: file.type, size: file.bytes.length } });
    await recordActivity(tx, actor, { type: "invoice_file", jobId: inv.jobId, body: `File added to invoice ${inv.number}: ${file.name}` });
  });
}

export async function setInvoiceFileShared(actor: Actor, id: string, fileId: string, shared: boolean) {
  await getInvoice(actor, id);
  const { count } = await db.invoiceFile.updateMany({ where: { id: fileId, invoiceId: id }, data: { shared } });
  if (!count) throw new NotFoundError("File not found");
}

export async function deleteInvoiceFile(actor: Actor, id: string, fileId: string) {
  const inv = await getInvoice(actor, id);
  const f = inv.files.find((x) => x.id === fileId);
  if (!f) throw new NotFoundError("File not found");
  await db.invoiceFile.delete({ where: { id: fileId } });
  await getBlobStore().del(f.blobPath);
  await recordActivity(db, actor, { type: "invoice_file", jobId: inv.jobId, body: `File removed from invoice ${inv.number}: ${f.name}` });
}

/** Staff download; customers get shared files of sent invoices through invoiceFileByToken. */
export async function invoiceFile(actor: Actor, id: string, fileId: string) {
  const f = (await getInvoice(actor, id)).files.find((x) => x.id === fileId);
  if (!f) throw new NotFoundError("File not found");
  return { file: f, blob: await getBlobStore().get(f.blobPath) };
}

export async function invoiceFileByToken(token: string, fileId: string) {
  const f = (await invoiceByToken(token))?.files.find((x) => x.id === fileId && x.shared);
  return f ? { file: f, blob: await getBlobStore().get(f.blobPath) } : null;
}

/** Who can be picked as the salesperson: the owner and office staff of the invoice's company. */
export async function invoiceSalespeople(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  return db.user.findMany({ where: { active: true, OR: [{ role: "owner" }, { role: "office", companyIds: { has: companyId } }] }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

/** The customer's addresses, for the invoice's address picker. */
export async function invoiceAddressChoices(actor: Actor, id: string) {
  const inv = await getInvoice(actor, id);
  if (!inv.job.customerId) return [];
  return db.property.findMany({ where: { customerId: inv.job.customerId }, orderBy: { createdAt: "asc" }, select: { id: true, street: true, unit: true, city: true, state: true, zip: true } });
}

/** The company's products and services (Settings -> Products), for "Add from products" in the editor. */
export async function invoiceProducts(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  return db.catalogItem.findMany({ where: { companyId, active: true }, orderBy: { name: "asc" }, select: { id: true, name: true, description: true, unitCents: true, taxable: true } });
}

const adjustmentInput = z.object({
  kind: z.enum(ADJUSTMENT_KINDS),
  /** "fixed": `value` is cents. "percent": `value` is basis points of what's still owed. */
  type: z.enum(["fixed", "percent"]),
  value: z.number().int().min(1, "Enter an amount").max(1_000_000_000, "That amount is too large"),
  name: z.string().trim().max(120),
  note: z.string().trim().max(1000).default(""),
});
export type AdjustmentInput = z.input<typeof adjustmentInput>;

/** Apply Late Fee / Apply Discount. Works on sent invoices that already have payments; a discount can't take off more than is owed. */
export async function applyAdjustment(actor: Actor, id: string, raw: AdjustmentInput) {
  const input = adjustmentInput.parse(raw);
  const kind: AdjustmentKind = input.kind;
  if (input.type === "percent" && input.value > 10_000) throw new ValidationError("A percent can't be over 100");
  await getInvoice(actor, id);
  return db.$transaction(async (tx) => {
    const inv = await lock(tx, id);
    if (inv.status === "void") throw new ValidationError("This invoice is void");
    const base = inv.balanceCents;
    if (input.type === "percent" && base <= 0) throw new ValidationError("Nothing is owed on this invoice, so there's nothing to take a percent of");
    const amountCents = input.type === "fixed" ? input.value : Math.round((base * input.value) / 10_000);
    if (amountCents <= 0) throw new ValidationError("That works out to $0.00");
    if (kind === "discount" && amountCents > base) throw new ValidationError(`Only ${formatCents(base, { cents: true })} is owed, so the discount can't be more than that`);
    const name = input.name || ADJUSTMENT_LABEL[kind];
    const a = await tx.invoiceAdjustment.create({ data: { invoiceId: id, kind, name, note: input.note, amountCents, percentBps: input.type === "percent" ? input.value : null, addedByName: nameOf(actor) } });
    await tx.invoice.update({ where: { id }, data: { version: { increment: 1 } } });
    await recordActivity(tx, actor, { type: kind === "late_fee" ? "invoice_late_fee" : "invoice_discount", jobId: inv.jobId, body: `${name} of ${formatCents(amountCents, { cents: true })} ${kind === "late_fee" ? "added to" : "taken off"} invoice ${inv.number}` });
    return a;
  });
}

/** Takes a late fee or discount back off. Refused if payments would then be more than the total. */
export async function removeAdjustment(actor: Actor, adjustmentId: string) {
  const a = await db.invoiceAdjustment.findUnique({ where: { id: adjustmentId } });
  if (!a) throw new NotFoundError("Not found");
  await getInvoice(actor, a.invoiceId);
  await db.$transaction(async (tx) => {
    const inv = await lock(tx, a.invoiceId);
    if (inv.status === "void") throw new ValidationError("This invoice is void");
    if (a.kind === "late_fee" && inv.balanceCents - a.amountCents < 0) throw new ValidationError("The customer has already paid part of this fee, so it can't be removed. Refund or credit them instead.");
    await tx.invoiceAdjustment.delete({ where: { id: adjustmentId } });
    await tx.invoice.update({ where: { id: inv.id }, data: { version: { increment: 1 } } });
    await recordActivity(tx, actor, { type: "invoice_edited", jobId: inv.jobId, body: `${a.name} of ${formatCents(a.amountCents, { cents: true })} removed from invoice ${inv.number}` });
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

/** "I'll pay another way" on the customer's link: the office sees it and watches for the money. Nothing is recorded as paid. */
export async function requestOfflinePayment(token: string, rawNote: string) {
  const note = z.string().trim().max(500, "Keep the note under 500 characters").parse(rawNote);
  const found = await invoiceByToken(token);
  if (!found) throw new NotFoundError("Invoice not found");
  await db.$transaction(async (tx) => {
    const inv = await lock(tx, found.id);
    if (inv.status !== "sent" || inv.balanceCents <= 0) throw new ValidationError("Nothing is owed on this invoice");
    if (inv.offlineRequested) return;
    await tx.invoice.update({ where: { id: inv.id }, data: { offlineRequestedAt: new Date(), offlineNote: note } });
    await recordActivity(tx, SYSTEM("Customer"), { type: "invoice_offline_requested", jobId: inv.jobId, customerId: inv.job.customerId, body: `Customer will pay ${formatCents(inv.balanceCents, { cents: true })} on invoice ${inv.number} another way${note ? `: ${note}` : ""}` });
  });
  await flushOutboxSoon();
}

/** The approved proposal's payments (deposit, named payments, balance), and the invoice each is already on. */
export async function paymentSchedule(actor: Actor, invoiceId: string) {
  const inv = await getInvoice(actor, invoiceId);
  const q = await db.quote.findFirst({ where: { jobId: inv.jobId, status: "accepted" }, orderBy: { acceptedAt: "desc" }, select: { id: true } });
  if (!q) return null;
  const { getQuote } = await import("./quotes");
  const quote = await getQuote(actor, q.id);
  const others = await db.invoice.findMany({ where: { jobId: inv.jobId, status: { not: "void" } }, select: { id: true, number: true, quoteId: true, items: { select: { description: true } } } });
  const rows = quote.totals.schedule
    .filter((s) => s.cents > 0)
    .map((s, i) => {
      const line = `${s.label}, proposal ${quote.number}`;
      const on = others.find((o) => o.items.some((x) => x.description === line)) ?? (i === 0 && s.label === "Deposit" ? others.find((o) => o.quoteId === quote.id) : undefined);
      return { label: s.label, cents: s.cents, line, invoice: on ? { id: on.id, number: on.number } : null };
    });
  return { quoteNumber: quote.number, quoteId: quote.id, shown: quote.showSchedule, rows };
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

const paymentInput = z.object({ amountCents: cents.min(1, "Enter an amount"), paidOn: ymd, method: z.enum(PAY_METHODS as [string, ...string[]]), reference: z.string().trim().max(120), note: z.string().trim().max(1000).default(""), isDeposit: z.boolean().default(false) });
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
    await recordActivity(tx, actor, { type: "invoice_payment", jobId: inv.jobId, body: `${input.isDeposit ? "Deposit of " : ""}${formatCents(input.amountCents)} received on ${inv.number} (${PAY_METHOD_LABEL[method]})` });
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
  for (const f of inv.files) await getBlobStore().del(f.blobPath).catch(() => undefined);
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
