// Bulldog change orders (DripJobs-style): work added to, or taken off, an approved proposal. The office writes one,
// sends the customer a private link (go.<host>/co/<token>) or marks it accepted, and an accepted one raises the job's
// total and opens its invoice (emailed to the customer). Nothing is charged; nothing is texted unless the office presses "Text link". An accepted change order never
// changes again: a further change is a new change order.

import { createHash } from "node:crypto";
import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { clientUrl } from "@/lib/env";
import { getBlobStore } from "@/lib/integrations/blob";
import { blockedReason, sendTextAs, textClientFor } from "./messaging";
import { formatCents } from "@/lib/money";
import { normalizeEmail } from "@/lib/phone";
import { changeOrderTotals, type ClientChangeOrder } from "@/lib/quote-math";
import type { ChangeOrderStatus, Prisma } from "@/generated/prisma/client";
import { ForbiddenError, NotFoundError, SYSTEM, ValidationError, canWorkIn, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { nextNumber } from "./companies";
import { easternYmd } from "./dispatch";

const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);
export const changeOrderLink = (token: string) => `${clientUrl()}/co/${token}`;

const include = {
  items: { orderBy: { sortOrder: "asc" } },
  company: true,
  quote: { select: { id: true, number: true, displayName: true, status: true, acceptedTotalCents: true, taxRateBps: true, token: true } },
  job: { include: { customer: true, property: true, deal: { select: { id: true, title: true, stage: true } } } },
} satisfies Prisma.ChangeOrderInclude;
type Loaded = Prisma.ChangeOrderGetPayload<{ include: typeof include }>;

function view(c: Loaded) {
  const totals = changeOrderTotals(c.items, c.taxRateBps);
  return { ...c, totals, link: changeOrderLink(c.token), editable: c.status === "draft" || c.status === "sent" };
}
export type ChangeOrderView = ReturnType<typeof view>;

async function load(actor: Actor, id: string) {
  const c = await db.changeOrder.findUnique({ where: { id }, include });
  if (!c || !canWorkIn(actor, c.companyId)) throw new NotFoundError("Change order not found");
  return view(c);
}
export const getChangeOrder = load;

async function lock(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "ChangeOrder" WHERE "id" = ${id} FOR UPDATE`;
  return view(await tx.changeOrder.findUniqueOrThrow({ where: { id }, include }));
}

/** Only pending and sent change orders change. */
async function edit<T>(actor: Actor, id: string, what: string, fn: (tx: Tx, c: ChangeOrderView) => Promise<T>): Promise<T> {
  await load(actor, id);
  return db.$transaction(async (tx) => {
    const c = await lock(tx, id);
    if (!c.editable) throw new ValidationError(`This change order is ${c.status === "accepted" ? "accepted" : "cancelled"}, so it can't change. Start a new one.`);
    const out = await fn(tx, c);
    await tx.changeOrder.update({ where: { id }, data: { version: { increment: 1 } } });
    if (c.status === "sent" && what) await recordActivity(tx, actor, { type: "change_order_edited", jobId: c.jobId, quoteId: c.quoteId, changeOrderId: id, body: `${c.number}: ${what} after sending` });
    return out;
  });
}

/** What the job's contract is worth before this change order: the approved proposal plus change orders accepted earlier. */
async function contractBefore(tx: Tx | typeof db, c: { quoteId: string; id: string; acceptedAt: Date | null }) {
  const q = await tx.quote.findUniqueOrThrow({ where: { id: c.quoteId }, select: { acceptedTotalCents: true } });
  const earlier = await tx.changeOrder.findMany({
    where: { quoteId: c.quoteId, status: "accepted", id: { not: c.id }, ...(c.acceptedAt ? { acceptedAt: { lt: c.acceptedAt } } : {}) },
    select: { acceptedTotalCents: true },
  });
  return (q.acceptedTotalCents ?? 0) + earlier.reduce((s, e) => s + (e.acceptedTotalCents ?? 0), 0);
}

export async function clientChangeOrder(c: ChangeOrderView): Promise<ClientChangeOrder> {
  const p = c.job.property;
  return {
    number: c.number,
    title: c.title || `Change to ${c.quote.displayName || c.job.title}`,
    status: c.status,
    date: easternYmd(c.sentAt ?? c.createdAt),
    note: c.note,
    company: { name: c.company.name, phone: c.company.phone, color: c.company.color },
    customer: { name: c.job.customer?.name ?? "", email: c.job.customer?.email ?? "" },
    address: p ? [p.street, p.unit, `${p.city}, ${p.state} ${p.zip ?? ""}`.trim()].filter(Boolean).join(", ") : "",
    proposal: { number: c.quote.number, title: c.quote.displayName || c.job.title },
    taxRateBps: c.taxRateBps,
    items: c.items.map((i) => ({ id: i.id, name: i.name, description: i.description, qty: i.qty, unit: i.unit, unitCents: i.unitCents, taxable: i.taxable })),
    totals: c.totals,
    contractBeforeCents: await contractBefore(db, c),
    accepted: c.status === "accepted" && c.acceptedAt ? { signerName: c.signerName ?? "", method: c.signatureMethod ?? "", at: c.acceptedAt.toISOString(), hasImage: Boolean(c.signatureImagePath) } : null,
  };
}

// ---------- making one ----------

async function approvedQuote(actor: Actor, quoteId: string) {
  const q = await db.quote.findUnique({ where: { id: quoteId }, include: { company: true } });
  if (!q || !canWorkIn(actor, q.companyId)) throw new NotFoundError("Proposal not found");
  if (q.status !== "accepted") throw new ValidationError("Change orders are for approved proposals. Edit this proposal instead.");
  return q;
}

async function create(tx: Tx, actor: Actor, q: Awaited<ReturnType<typeof approvedQuote>>, title: string) {
  const co = await tx.changeOrder.create({
    data: {
      companyId: q.companyId,
      quoteId: q.id,
      jobId: q.jobId,
      number: `${q.company.jobPrefix}-CO-${await nextNumber(tx, `change_order_${q.companyId}`)}`,
      token: randomToken(),
      title,
      taxRateBps: q.taxRateBps,
      createdByName: nameOf(actor),
    },
  });
  await recordActivity(tx, actor, { type: "change_order_created", jobId: q.jobId, quoteId: q.id, changeOrderId: co.id, body: `Change order ${co.number} started` });
  return co;
}

export async function createChangeOrder(actor: Actor, quoteId: string, raw: { title?: string } = {}) {
  const title = z.string().trim().max(200).parse(raw.title ?? "");
  const q = await approvedQuote(actor, quoteId);
  return db.$transaction((tx) => create(tx, actor, q, title));
}

/** "Add to change order" on an add-on the customer didn't pick: goes on this proposal's pending change order (made if needed). */
export async function addDeclinedOption(actor: Actor, quoteId: string, itemId: string) {
  const q = await approvedQuote(actor, quoteId);
  const item = await db.quoteItem.findUnique({ where: { id: itemId } });
  if (!item || item.quoteId !== q.id || !item.optional || q.acceptedOptionIds.includes(item.id)) throw new NotFoundError("That add-on isn't one the customer passed on");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT "id" FROM "Quote" WHERE "id" = ${q.id} FOR UPDATE`;
    const open = await tx.changeOrder.findFirst({ where: { quoteId: q.id, status: "draft" }, orderBy: { createdAt: "desc" } });
    const co = open ?? (await create(tx, actor, q, ""));
    const last = await tx.changeOrderItem.findFirst({ where: { changeOrderId: co.id }, orderBy: { sortOrder: "desc" } });
    await tx.changeOrderItem.create({ data: { changeOrderId: co.id, name: item.name, description: item.description, qty: item.qty, unit: item.unit, unitCents: item.unitCents, taxable: item.taxable, sortOrder: (last?.sortOrder ?? -1) + 1 } });
    await tx.changeOrder.update({ where: { id: co.id }, data: { version: { increment: 1 } } });
    return co;
  });
}

// ---------- editing ----------

const metaInput = z.object({
  title: z.string().trim().max(200),
  note: z.string().trim().max(20_000),
  taxRateBps: z.number().int().min(0, "The tax rate can't be negative").max(5_000, "The tax rate looks too high"),
});

export async function saveChangeOrderMeta(actor: Actor, id: string, raw: z.input<typeof metaInput>) {
  const input = metaInput.parse(raw);
  await edit(actor, id, "Details changed", (tx) => tx.changeOrder.update({ where: { id }, data: input }));
}

const itemInput = z.object({
  name: z.string().trim().min(1, "Give the line a name").max(200),
  description: z.string().trim().max(20_000),
  qty: z.number().min(0, "Quantity can't be negative").max(1_000_000),
  unit: z.string().trim().max(20),
  unitCents: z.number().int().min(-2_000_000_000).max(2_000_000_000, "That amount is too large"),
  taxable: z.boolean(),
});
export type ChangeOrderItemInput = z.input<typeof itemInput>;

export async function saveChangeOrderItem(actor: Actor, id: string, itemId: string | null, raw: ChangeOrderItemInput) {
  const data = itemInput.parse(raw);
  await edit(actor, id, itemId ? `Line "${data.name}" changed` : `Line "${data.name}" added`, async (tx, c) => {
    if (itemId) {
      if (!c.items.some((i) => i.id === itemId)) throw new NotFoundError("Line not found");
      await tx.changeOrderItem.update({ where: { id: itemId }, data });
    } else await tx.changeOrderItem.create({ data: { ...data, changeOrderId: id, sortOrder: (c.items.at(-1)?.sortOrder ?? -1) + 1 } });
  });
}

export async function deleteChangeOrderItem(actor: Actor, id: string, itemId: string) {
  await edit(actor, id, "A line removed", async (tx, c) => {
    if (!c.items.some((i) => i.id === itemId)) throw new NotFoundError("Line not found");
    await tx.changeOrderItem.delete({ where: { id: itemId } });
  });
}

// ---------- sending ----------

function checkReady(c: ChangeOrderView) {
  if (!c.items.length) throw new ValidationError("Add at least one line first");
  if (!c.editable) throw new ValidationError(`This change order is ${c.status}`);
}

export async function markChangeOrderSent(actor: Actor, id: string) {
  await load(actor, id);
  return db.$transaction(async (tx) => {
    const c = await lock(tx, id);
    checkReady(c);
    if (c.status === "draft") {
      await tx.changeOrder.update({ where: { id }, data: { status: "sent", sentAt: new Date() } });
      await recordActivity(tx, actor, { type: "change_order_sent", jobId: c.jobId, quoteId: c.quoteId, changeOrderId: id, body: `Change order ${c.number} sent for ${formatCents(c.totals.totalCents, { cents: true })}` });
    }
    return { link: c.link };
  });
}

export async function textChangeOrder(actor: Actor, id: string) {
  const c = await load(actor, id);
  const cust = c.job.customer;
  if (!cust?.phone) throw new ValidationError("This customer has no phone number. Copy the link instead.");
  if (cust.smsOptOut) throw new ValidationError("This customer asked not to get texts. Copy the link and send it another way.");
  if (!textClientFor(c.company)) throw new ValidationError(`${c.company.shortName} has no texting number in Settings yet. Copy the link instead.`);
  const blocked = blockedReason(c.company, "sms", cust.phone);
  if (blocked) throw new ValidationError(blocked);
  checkReady(c);
  await markChangeOrderSent(actor, id);
  try {
    await sendTextAs(c.company, { to: cust.phone, content: `Hi ${cust.name.split(" ")[0]}, here is a change order to review and approve from ${c.company.name}: ${c.link}` });
  } catch (e) {
    console.error("[change order text]", e);
    throw new ValidationError("The text didn't go through. Copy the link and send it yourself.");
  }
  await recordActivity(db, actor, { type: "change_order_texted", jobId: c.jobId, quoteId: c.quoteId, changeOrderId: id, body: `Change order ${c.number} texted to ${cust.name}` });
}

// ---------- accepting ----------

function agreementHash(c: ChangeOrderView) {
  const canonical = JSON.stringify({
    changeOrder: c.id,
    number: c.number,
    version: c.version,
    proposal: c.quote.number,
    note: c.note,
    items: c.items.map((i) => [i.name, i.description, i.qty, i.unit, i.unitCents, i.taxable]),
    totals: [c.totals.subtotalCents, c.totals.taxCents, c.totals.totalCents],
  });
  return createHash("sha256").update(canonical).digest("hex");
}

async function accept(tx: Tx, actor: Actor, c: ChangeOrderView, signature: Prisma.ChangeOrderUpdateInput) {
  await tx.changeOrder.update({ where: { id: c.id }, data: { ...signature, status: "accepted", acceptedAt: new Date(), acceptedTotalCents: c.totals.totalCents, contentHash: agreementHash(c) } });
  await tx.job.update({ where: { id: c.jobId }, data: { totalCents: { increment: c.totals.totalCents } } });
  await recordActivity(tx, actor, {
    type: "change_order_accepted",
    jobId: c.jobId,
    quoteId: c.quoteId,
    changeOrderId: c.id,
    customerId: c.job.customerId,
    body: `Change order ${c.number} accepted for ${formatCents(c.totals.totalCents, { cents: true })}; the job total is now ${formatCents(c.job.totalCents + c.totals.totalCents, { cents: true })}`,
  });
  // Its invoice, already sent (open on the customer's link, payments can be entered); emailed after the transaction
  // (emailApprovalInvoiceSoon). A credit has none: it comes off the next invoice.
  const inv = c.totals.totalCents > 0 && !c.invoiceId ? await draftInvoiceFor(tx, actor, c, "Change order approval", true) : null;
  return { ...c.totals, invoiceId: inv?.id ?? null };
}

export async function acceptChangeOrderWithoutSignature(actor: Actor, id: string, raw: { signerName: string; note?: string }) {
  const name = z.string().trim().min(2, "Who approved it?").max(200).parse(raw.signerName);
  const note = z.string().trim().max(300).parse(raw.note ?? "");
  await load(actor, id);
  const r = await db.$transaction(async (tx) => {
    const c = await lock(tx, id);
    checkReady(c);
    if (!c.sentAt) await tx.changeOrder.update({ where: { id }, data: { sentAt: new Date() } });
    return accept(tx, actor, c, { signatureMethod: "staff", signerName: name, typedSignature: `Marked accepted by ${nameOf(actor)}${note ? `: ${note}` : ""}` });
  });
  await (await import("./outbound")).emailApprovalInvoiceSoon(r.invoiceId);
  return r;
}

const signInput = z.object({
  name: z.string().trim().min(2, "Enter your full name").max(200),
  email: z.string().trim().max(200).optional(),
  esignConsent: z.literal(true, { message: "Please agree to sign electronically" }),
  signature: z.discriminatedUnion("type", [
    z.object({ type: z.literal("drawn"), dataUrl: z.string().startsWith("data:image/png;base64,").max(500_000) }),
    z.object({ type: z.literal("typed"), text: z.string().trim().min(2, "Type your signature").max(100) }),
  ]),
});
export type ChangeOrderSignInput = z.input<typeof signInput>;

function signatureImage(dataUrl: string) {
  const buf = Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64");
  if (buf.length < 100 || buf.length > 300_000 || buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new ValidationError("Please draw your signature again");
  return buf;
}

/** The customer's private link. Null for unknown links and pending (unsent) change orders. */
export async function changeOrderByToken(token: string) {
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  const c = await db.changeOrder.findUnique({ where: { token }, include });
  return c && c.status !== "draft" ? view(c) : null;
}

export async function markChangeOrderViewed(id: string) {
  const c = await db.changeOrder.findUniqueOrThrow({ where: { id } });
  if (c.viewedAt) return;
  await db.changeOrder.update({ where: { id }, data: { viewedAt: new Date() } });
  await recordActivity(db, SYSTEM("Customer"), { type: "change_order_viewed", jobId: c.jobId, quoteId: c.quoteId, changeOrderId: id, body: `Customer opened change order ${c.number}` });
}

function openForCustomer(c: ChangeOrderView) {
  if (c.status === "accepted") throw new ValidationError("This change order is already approved");
  if (c.status !== "sent") throw new ValidationError("This change order is no longer open. Please contact us.");
}

export async function acceptChangeOrder(token: string, raw: ChangeOrderSignInput, meta: { ip: string | null; userAgent: string | null }) {
  const input = signInput.parse(raw);
  const c0 = await changeOrderByToken(token);
  if (!c0) throw new NotFoundError("Change order not found");
  openForCustomer(c0);
  const email = input.email ? normalizeEmail(input.email) : null;
  if (input.email && !email) throw new ValidationError("That email address doesn't look right");
  let signatureImagePath: string | null = null;
  if (input.signature.type === "drawn") {
    signatureImagePath = `change-orders/${c0.id}/signature-${randomToken(6)}.png`;
    await getBlobStore().put(signatureImagePath, signatureImage(input.signature.dataUrl), "image/png");
  }
  const r = await db.$transaction(async (tx) => {
    const c = await lock(tx, c0.id);
    openForCustomer(c);
    return accept(tx, SYSTEM("Customer"), c, {
      signatureMethod: input.signature.type,
      typedSignature: input.signature.type === "typed" ? input.signature.text : null,
      signatureImagePath,
      signerName: input.name,
      signerEmail: email ?? c.job.customer?.email ?? "",
      signerIp: meta.ip,
      signerAgent: meta.userAgent?.slice(0, 500) ?? null,
    });
  });
  await (await import("./outbound")).emailApprovalInvoiceSoon(r.invoiceId);
  return r;
}

export async function changeOrderSignatureImage(actor: Actor | null, idOrToken: { id?: string; token?: string }) {
  const c = idOrToken.token ? await changeOrderByToken(idOrToken.token) : await load(actor!, idOrToken.id!);
  if (!c?.signatureImagePath) return null;
  return getBlobStore().get(c.signatureImagePath);
}

// ---------- after ----------

export async function cancelChangeOrder(actor: Actor, id: string) {
  await load(actor, id);
  await db.$transaction(async (tx) => {
    const c = await lock(tx, id);
    if (c.status === "accepted") throw new ValidationError("An accepted change order can't be cancelled. Make a new change order with a credit line instead.");
    if (c.status === "cancelled") return;
    await tx.changeOrder.update({ where: { id }, data: { status: "cancelled", cancelledAt: new Date() } });
    await recordActivity(tx, actor, { type: "change_order_cancelled", jobId: c.jobId, quoteId: c.quoteId, changeOrderId: id, body: `Change order ${c.number} cancelled` });
  });
}

export async function deleteChangeOrder(actor: Actor, id: string) {
  const c = await load(actor, id);
  if (c.status !== "draft") throw new ValidationError("Only a pending change order (never sent) can be deleted. Cancel it instead.");
  await db.$transaction(async (tx) => {
    await tx.changeOrder.delete({ where: { id } });
    await recordActivity(tx, actor, { type: "change_order_deleted", jobId: c.jobId, quoteId: c.quoteId, body: `Pending change order ${c.number} deleted` });
  });
  return { quoteId: c.quoteId };
}

/** A draft invoice for an accepted change order, for the office to check and send. Once per change order. */
export async function draftChangeOrderInvoice(actor: Actor, id: string) {
  await load(actor, id);
  return db.$transaction(async (tx) => {
    const c = await lock(tx, id);
    if (c.status !== "accepted") throw new ValidationError("Invoice a change order once it's accepted");
    if (c.invoiceId) throw new ValidationError("This change order already has an invoice");
    if (c.totals.totalCents <= 0) throw new ValidationError("This change order is a credit. Take it off the next invoice instead.");
    return draftInvoiceFor(tx, actor, c);
  });
}

/** The change order's draft invoice (its lines and tax). Nothing goes to the customer from here. */
async function draftInvoiceFor(tx: Tx, actor: Actor, c: ChangeOrderView, createdByName = nameOf(actor), sent = false) {
  const number = `${c.company.jobPrefix}-INV-${await nextNumber(tx, `invoice_${c.companyId}`)}`;
  const issuedOn = easternYmd(new Date());
  const inv = await tx.invoice.create({
    data: {
      companyId: c.companyId,
      jobId: c.jobId,
      number,
      token: randomToken(),
      title: `Change order ${c.number}${c.title ? `: ${c.title}` : ""}`,
      issuedOn,
      dueOn: issuedOn,
      taxCents: c.totals.taxCents,
      createdByName,
      ...(sent ? { status: "sent" as const, sentAt: new Date() } : {}),
      items: { create: c.items.map((i, n) => ({ sortOrder: n, description: i.name, qty: i.qty, unitCents: i.unitCents })) },
    },
  });
  await tx.changeOrder.update({ where: { id: c.id }, data: { invoiceId: inv.id } });
  await recordActivity(tx, actor, { type: sent ? "invoice_sent" : "invoice_created", jobId: c.jobId, changeOrderId: c.id, body: sent ? `Invoice ${number} for change order ${c.number} is open for the customer` : `Draft invoice ${number} for change order ${c.number} (check it and send it)` });
  return inv;
}

// ---------- lists ----------

export type ChangeOrderFilter = "all" | ChangeOrderStatus;

export async function listChangeOrders(actor: Actor, opts: { companyId: string; filter: ChangeOrderFilter; q?: string }) {
  if (!canWorkIn(actor, opts.companyId)) throw new ForbiddenError("Not your company");
  const has = (v: string) => ({ contains: v, mode: "insensitive" as const });
  const q = opts.q?.trim();
  const rows = await db.changeOrder.findMany({
    where: {
      companyId: opts.companyId,
      ...(opts.filter === "all" ? {} : { status: opts.filter }),
      ...(q ? { OR: [{ number: has(q) }, { title: has(q) }, { quote: { number: has(q) } }, { job: { title: has(q) } }, { job: { customer: { name: has(q) } } }] } : {}),
    },
    include,
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return rows.map(view);
}

export async function changeOrdersForQuote(actor: Actor, quoteId: string) {
  const rows = await db.changeOrder.findMany({ where: { quoteId }, include, orderBy: { createdAt: "asc" } });
  return rows.filter((c) => canWorkIn(actor, c.companyId)).map(view);
}

/**
 * For the customer's proposal page (reached by the proposal's private link): change orders they were sent or accepted,
 * with their own links. Never drafts or cancelled ones.
 */
/** The sent change orders of a proposal, as its page shows them for approval. */
export async function openChangeOrders(quoteId: string) {
  const rows = await db.changeOrder.findMany({ where: { quoteId, status: "sent" }, include, orderBy: { createdAt: "asc" } });
  return Promise.all(rows.map(async (c) => ({ token: c.token, c: await clientChangeOrder(view(c)) })));
}

/** The change orders shown above an approved proposal (DripJobs-style cards), newest first. */
export async function proposalChangeOrders(quoteId: string) {
  const rows = await db.changeOrder.findMany({ where: { quoteId, status: { in: ["sent", "accepted"] } }, include, orderBy: { createdAt: "desc" } });
  return Promise.all(rows.map(async (c) => ({ token: c.token, c: await clientChangeOrder(view(c)) })));
}

export async function customerChangeOrders(quoteId: string) {
  const rows = await db.changeOrder.findMany({ where: { quoteId, status: { in: ["sent", "accepted"] } }, include, orderBy: { createdAt: "asc" } });
  return rows.map((c) => {
    const v = view(c);
    return { number: c.number, title: c.title, status: c.status, acceptedOn: c.acceptedAt, totalCents: c.acceptedTotalCents ?? v.totals.totalCents, token: c.token };
  });
}

export async function changeOrdersForJob(actor: Actor, jobId: string) {
  const rows = await db.changeOrder.findMany({ where: { jobId }, include, orderBy: { createdAt: "asc" } });
  return rows.filter((c) => canWorkIn(actor, c.companyId)).map(view);
}

export async function changeOrderActivity(actor: Actor, id: string) {
  await load(actor, id);
  return db.activity.findMany({ where: { changeOrderId: id }, orderBy: { createdAt: "desc" }, take: 100 });
}


/** For the customer portal: change orders this company sent the customer (never drafts or cancelled ones). */
export async function portalChangeOrders(companyId: string, customerId: string) {
  const rows = await db.changeOrder.findMany({ where: { companyId, job: { customerId }, status: { in: ["sent", "accepted"] } }, include, orderBy: { createdAt: "desc" } });
  return rows.map((c) => ({ number: c.number, title: c.title, status: c.status, totalCents: c.acceptedTotalCents ?? view(c).totals.totalCents, token: c.token, date: c.sentAt ?? c.createdAt }));
}

/** For the proposal PDF: the proposal's sent and accepted change orders, oldest first, with lines, totals and the signature picture. */
export async function changeOrdersForPrint(quoteId: string) {
  const rows = await db.changeOrder.findMany({ where: { quoteId, status: { in: ["sent", "accepted"] } }, include: { items: { orderBy: { sortOrder: "asc" } } }, orderBy: { createdAt: "asc" } });
  return Promise.all(
    rows.map(async (c) => ({
      id: c.id,
      number: c.number,
      title: c.title,
      status: c.status,
      acceptedAt: c.acceptedAt,
      signatureMethod: c.signatureMethod,
      signerName: c.signerName,
      taxRateBps: c.taxRateBps,
      items: c.items,
      totals: changeOrderTotals(c.items, c.taxRateBps),
      signature: c.signatureImagePath ? await getBlobStore().get(c.signatureImagePath) : null,
    })),
  );
}
