// Online payments (Bulldog, DripJobs "Payments"): Settings -> Payments, the customer's Pay buttons on an invoice and on an
// approved proposal (Approve & Pay), Stripe Checkout, and recording what Stripe says was paid. Nothing is charged by the
// office: the customer pays on Stripe's page. Stripe stays in test mode until the owner allows a live key.

import { z } from "zod";
import { db } from "@/lib/db";
import { clientUrl } from "@/lib/env";
import { getStripeClient, type CheckoutSession } from "@/lib/integrations/stripe";
import { formatCents, parseDollars } from "@/lib/money";
import { feeFor, financingOffer, methodsFor, paymentSettingsOf, payOptionsOf, payOptionsSchema, type OnlineMethod, type PayOptions, type PaymentSettings } from "@/lib/payment-options";
import { Prisma } from "@/generated/prisma/client";
import { ForbiddenError, NotFoundError, SYSTEM, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { easternYmd } from "./dispatch";

// ---------- settings ----------

/** Whether a payment provider is connected, and in which mode. Never shows the key. */
export function stripeStatus() {
  const c = getStripeClient();
  const key = process.env.STRIPE_SECRET_KEY ?? "";
  return { connected: Boolean(c), mode: c?.mode ?? null, liveKeyBlocked: !c && key.startsWith("sk_live_") };
}

async function remodelCompany(actor: Actor, companyId: string) {
  const c = await db.company.findUnique({ where: { id: companyId } });
  if (!c || !canWorkIn(actor, companyId)) throw new NotFoundError("Company not found");
  if (c.kind !== "remodel") throw new ValidationError("Online payments are for Bulldog's invoices and proposals");
  return c;
}

export async function paymentSettings(actor: Actor, companyId: string) {
  const c = await remodelCompany(actor, companyId);
  return { company: { id: c.id, name: c.name }, settings: paymentSettingsOf(c.payments), payInstructions: c.payInstructions, stripe: stripeStatus() };
}

const feePct = (label: string) =>
  z
    .number()
    .int()
    .min(0, `${label} can't be negative`)
    .max(1000, `${label} can be up to 10%`);
const strictOptions = z.object({ card: z.boolean(), ach: z.boolean(), alt: z.boolean(), waiveCardFee: z.boolean(), waiveAchFee: z.boolean(), financing: z.boolean().default(true) });
const settingsInput = z.object({
  cardOn: z.boolean(),
  cardFeeBps: feePct("The card fee"),
  achOn: z.boolean(),
  achFeeBps: feePct("The ACH fee"),
  achFeeMaxCents: z.number().int().min(0, "The ACH fee cap can't be negative").max(100_000, "The ACH fee cap can be up to $1,000").nullable(),
  altOn: z.boolean(),
  altLabel: z.string().trim().min(1, "Name the alternative payment button").max(40, "Keep the button name under 40 characters"),
  altQuoteText: z.string().trim().max(4000),
  financingText: z.string().trim().max(4000),
  financingOn: z.boolean().default(false),
  acornLink: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || /^https:\/\/[^\s]+$/.test(v), "The Acorn link should start with https://")
    .default(""),
  financingAprBps: z.number().int().min(0).max(4000, "The example rate can be up to 40%").nullable().default(null),
  financingMonths: z.number().int().min(6, "The example term is 6 to 240 months").max(240, "The example term is 6 to 240 months").nullable().default(null),
  deposit: strictOptions,
  invoice: strictOptions,
});
export type PaymentSettingsInput = z.input<typeof settingsInput>;

export async function savePaymentSettings(actor: Actor, companyId: string, raw: PaymentSettingsInput) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner changes payment settings");
  await remodelCompany(actor, companyId);
  const input = settingsInput.parse(raw);
  if (input.financingOn && !input.acornLink) throw new ValidationError("Add your Acorn link to show financing on proposals");
  if ((input.financingAprBps === null) !== (input.financingMonths === null)) throw new ValidationError("For the monthly estimate, give both the example rate and the number of months (or neither)");
  await db.company.update({ where: { id: companyId }, data: { payments: input as Prisma.InputJsonValue } });
  return paymentSettingsOf(input);
}

/** Per invoice or per proposal: how its customer may pay. null puts it back on the Settings defaults. */
export async function setPayOptions(actor: Actor, what: { invoiceId?: string; quoteId?: string }, raw: PayOptions | null) {
  const opts = raw === null ? null : (payOptionsSchema.parse(raw) as Prisma.InputJsonValue);
  if (what.invoiceId) {
    const inv = await db.invoice.findUnique({ where: { id: what.invoiceId } });
    if (!inv || !canWorkIn(actor, inv.companyId)) throw new NotFoundError("Invoice not found");
    if (inv.status === "void") throw new ValidationError("This invoice is void");
    await db.invoice.update({ where: { id: inv.id }, data: { payOptions: opts ?? Prisma.DbNull } });
    return;
  }
  const q = await db.quote.findUnique({ where: { id: what.quoteId ?? "" } });
  if (!q || !canWorkIn(actor, q.companyId)) throw new NotFoundError("Proposal not found");
  if (q.status !== "draft" && q.status !== "sent") throw new ValidationError(`This proposal is ${q.status}`);
  await db.quote.update({ where: { id: q.id }, data: { payOptions: opts ?? Prisma.DbNull } });
}

/** What applies to an invoice: its own choice, else its proposal's (deposit invoices), else the Settings default. */
export async function invoicePayOptions(inv: { payOptions: unknown; quoteId: string | null }, s: PaymentSettings): Promise<PayOptions> {
  if (inv.payOptions) return payOptionsOf(inv.payOptions, s.invoice);
  if (inv.quoteId) {
    const q = await db.quote.findUnique({ where: { id: inv.quoteId }, select: { payOptions: true } });
    return payOptionsOf(q?.payOptions, s.deposit);
  }
  return s.invoice;
}

// ---------- the customer's side ----------

type PayableInvoice = { id: string; companyId: string; token: string; number: string; status: string; balanceCents: number; payOptions: unknown; quoteId: string | null; company: { payments: unknown; payInstructions: string }; job: { title: string; customer: { email: string | null } | null } };

/** The Pay box: which methods (with the fee on the balance), and the alternative payment, if any. */
export async function payChoices(inv: PayableInvoice, where: "invoice" | "quote") {
  const s = paymentSettingsOf(inv.company.payments);
  const o = await invoicePayOptions(inv, s);
  const connected = Boolean(getStripeClient());
  const methods = methodsFor(s, o, connected).map((m) => ({ method: m, feeCents: feeFor(m, inv.balanceCents, s, o), feeBps: m === "card" ? (o.waiveCardFee ? 0 : s.cardFeeBps) : o.waiveAchFee ? 0 : s.achFeeBps, feeMaxCents: m === "ach" && !o.waiveAchFee ? s.achFeeMaxCents : null }));
  const altText = where === "quote" ? s.altQuoteText || inv.company.payInstructions : inv.company.payInstructions;
  const alt = s.altOn && o.alt && altText ? { label: s.altLabel, text: altText } : null;
  return { balanceCents: inv.balanceCents, methods, alt, financingText: s.financingText };
}

const startInput = z.object({ method: z.enum(["card", "ach"]), amount: z.string().trim().max(20) });

async function startCheckout(inv: PayableInvoice, raw: z.input<typeof startInput>, back: { success: string; cancel: string }) {
  const input = startInput.parse(raw);
  const client = getStripeClient();
  if (!client) throw new ValidationError("Online payment isn't available right now. Please contact us.");
  if (inv.status !== "sent") throw new ValidationError("This invoice can't be paid online");
  if (inv.balanceCents <= 0) throw new ValidationError("Nothing is owed on this invoice");
  const s = paymentSettingsOf(inv.company.payments);
  const o = await invoicePayOptions(inv, s);
  const method = input.method as OnlineMethod;
  if (!methodsFor(s, o, true).includes(method)) throw new ValidationError("That way of paying isn't offered here");
  const amountCents = input.amount ? parseDollars(input.amount) : inv.balanceCents;
  if (!amountCents || amountCents < 100) throw new ValidationError("Enter an amount of at least $1.00");
  if (amountCents > inv.balanceCents) throw new ValidationError(`The most you can pay here is ${formatCents(inv.balanceCents, { cents: true })}`);
  const feeCents = feeFor(method, amountCents, s, o);
  const session = await client.createCheckout({
    method,
    amountCents,
    feeCents,
    description: `Invoice ${inv.number}${inv.job.title ? `: ${inv.job.title}` : ""}`,
    customerEmail: inv.job.customer?.email,
    successUrl: back.success,
    cancelUrl: back.cancel,
    metadata: { invoiceId: inv.id, invoiceNumber: inv.number },
  });
  await db.paymentCheckout.create({ data: { companyId: inv.companyId, invoiceId: inv.id, sessionId: session.id, method, amountCents, feeCents } });
  if (!session.url) throw new ValidationError("Online payment isn't available right now. Please contact us.");
  return session.url;
}

/** "Pay" on the customer's invoice link: the Stripe page to go to. */
export async function startInvoiceCheckout(token: string, raw: z.input<typeof startInput>) {
  const { invoiceByToken } = await import("./invoices");
  const inv = await invoiceByToken(token);
  if (!inv) throw new NotFoundError("Invoice not found");
  const base = `${clientUrl()}/i/${token}`;
  return startCheckout(inv, raw, { success: `${base}?checkout={CHECKOUT_SESSION_ID}`, cancel: base });
}

/** The deposit invoice an approved proposal drafted. */
async function depositInvoice(quoteId: string) {
  return db.invoice.findFirst({ where: { quoteId, status: { not: "void" } }, orderBy: { createdAt: "asc" }, select: { id: true, token: true, status: true } });
}

export async function depositInvoiceIds(quoteId: string) {
  return (await db.invoice.findMany({ where: { quoteId }, select: { id: true } })).map((i) => i.id);
}

/** Approve & Pay: the deposit's Pay box on the proposal link, once it's approved. Null when there's nothing to pay. */
export async function depositChoices(quoteId: string) {
  const d = await depositInvoice(quoteId);
  if (!d) return null;
  const { getInvoice } = await import("./invoices");
  const inv = await getInvoice(SYSTEM("Customer"), d.id);
  if (inv.status === "void" || inv.balanceCents <= 0) return { paid: inv.paidCents > 0, choices: null };
  return { paid: false, choices: await payChoices({ ...inv, status: "sent" }, "quote") };
}

/** "Pay deposit" on the proposal link: opens the deposit invoice to the customer (if the office hadn't) and goes to Stripe. */
export async function startDepositCheckout(quoteToken: string, raw: z.input<typeof startInput>) {
  const { quoteByToken } = await import("./quotes");
  const q = await quoteByToken(quoteToken);
  if (!q || q.status !== "accepted") throw new NotFoundError("Proposal not found");
  const d = await depositInvoice(q.id);
  if (!d) throw new ValidationError("There's no deposit to pay on this proposal");
  const { getInvoice, markSent } = await import("./invoices");
  if (d.status === "draft") await markSent(SYSTEM("Customer"), d.id);
  const inv = await getInvoice(SYSTEM("Customer"), d.id);
  const base = `${clientUrl()}/q/${quoteToken}`;
  return startCheckout(inv, raw, { success: `${base}?checkout={CHECKOUT_SESSION_ID}`, cancel: base });
}

// ---------- recording what Stripe says ----------

/**
 * Brings one checkout up to date with Stripe and records the payment once it's paid (exactly once). Called when the
 * customer comes back from Stripe and by the webhook. `failed` = Stripe reported the bank payment failed.
 */
export async function syncCheckout(sessionId: string, opts: { failed?: boolean } = {}) {
  const row = await db.paymentCheckout.findUnique({ where: { sessionId } });
  if (!row) return null;
  if (row.status === "paid" || row.status === "failed" || row.status === "expired") return row;
  const client = getStripeClient();
  if (!client) return row;
  const s: CheckoutSession = await client.getCheckout(sessionId);
  if (opts.failed) return finish(row.id, "failed", "Bank payment failed");
  if (s.status === "expired") return finish(row.id, "expired");
  if (s.paymentStatus !== "paid") {
    if (s.status === "complete" && row.status !== "processing") {
      await recordActivity(db, SYSTEM("Online payment"), { type: "online_payment_processing", jobId: (await jobOf(row.invoiceId)).jobId, body: `${formatCents(row.amountCents, { cents: true })} bank payment started on ${(await jobOf(row.invoiceId)).number}; it takes a few days to clear` });
      return db.paymentCheckout.update({ where: { id: row.id }, data: { status: "processing" } });
    }
    return row;
  }
  // Paid: claim it so a webhook and the customer's return can't both record it.
  const claimed = await db.paymentCheckout.updateMany({ where: { id: row.id, status: { in: ["open", "processing"] } }, data: { status: "recording" } });
  if (!claimed.count) return db.paymentCheckout.findUnique({ where: { id: row.id } });
  try {
    const { getInvoice, recordInvoicePayment } = await import("./invoices");
    const by = SYSTEM("Online payment");
    const inv = await getInvoice(by, row.invoiceId);
    const amountCents = Math.min(row.amountCents, inv.balanceCents);
    let paymentId: string | null = null;
    if (amountCents > 0) {
      const p = await recordInvoicePayment(by, row.invoiceId, { amountCents, paidOn: easternYmd(new Date()), method: row.method === "card" ? "card" : "bank", reference: `Online ${sessionId.slice(-8)}`, isDeposit: Boolean(inv.quoteId) });
      await db.invoicePayment.update({ where: { id: p.id }, data: { feeCents: row.feeCents, checkoutId: row.id } });
      paymentId = p.id;
    }
    if (amountCents < row.amountCents) {
      await recordActivity(db, by, { type: "online_overpaid", jobId: inv.jobId, body: `${formatCents(row.amountCents - amountCents, { cents: true })} more than was owed on ${inv.number} came in online. Refund it in Stripe.` });
    }
    const done = await db.paymentCheckout.update({ where: { id: row.id }, data: { status: "paid", paymentId, paymentIntentId: s.paymentIntent } });
    if (paymentId) {
      const { emailReceipt } = await import("./outbound");
      await emailReceipt(by, paymentId);
    }
    return done;
  } catch (e) {
    await db.paymentCheckout.update({ where: { id: row.id }, data: { status: "processing" } });
    throw e;
  }
}

async function jobOf(invoiceId: string) {
  return db.invoice.findUniqueOrThrow({ where: { id: invoiceId }, select: { jobId: true, number: true } });
}

async function finish(id: string, status: "failed" | "expired", note?: string) {
  const row = await db.paymentCheckout.update({ where: { id }, data: { status } });
  if (note) {
    const j = await jobOf(row.invoiceId);
    await recordActivity(db, SYSTEM("Online payment"), { type: "online_payment_failed", jobId: j.jobId, body: `${note}: ${formatCents(row.amountCents, { cents: true })} on ${j.number}` });
  }
  return row;
}

/** Webhook events this app acts on. */
export async function handleStripeEvent(event: { type: string; data: { object: Record<string, unknown> } }) {
  const id = String(event.data.object.id ?? "");
  if (!id) return null;
  if (event.type === "checkout.session.async_payment_failed") return syncCheckout(id, { failed: true });
  if (["checkout.session.completed", "checkout.session.async_payment_succeeded", "checkout.session.expired"].includes(event.type)) return syncCheckout(id);
  return null;
}

/** What the customer sees when they come back from Stripe. */
export async function checkoutOutcome(sessionId: string | undefined, invoiceIds: string[]) {
  if (!sessionId || !/^[\w-]{6,200}$/.test(sessionId)) return null;
  const row = await syncCheckout(sessionId).catch((e) => {
    console.error("[checkout]", e);
    return db.paymentCheckout.findUnique({ where: { sessionId } });
  });
  if (!row || !invoiceIds.includes(row.invoiceId)) return null;
  // Promise a receipt only when one went out (a company in test mode or without an email sender sends none).
  const receiptSent = row.paymentId ? Boolean(await db.outboundMessage.findFirst({ where: { kind: "receipt", recordId: row.paymentId, status: "sent" }, select: { id: true } })) : false;
  return { status: row.status, amountCents: row.amountCents, feeCents: row.feeCents, method: row.method as OnlineMethod, receiptSent };
}

/** Office: the online attempts on an invoice, newest first. */
export async function checkoutsFor(actor: Actor, invoiceId: string) {
  const inv = await db.invoice.findUnique({ where: { id: invoiceId }, select: { companyId: true } });
  if (!inv || !canWorkIn(actor, inv.companyId)) throw new NotFoundError("Invoice not found");
  return db.paymentCheckout.findMany({ where: { invoiceId }, orderBy: { createdAt: "desc" }, take: 20 });
}

// ---------- financing (Acorn) ----------

/** The financing widget on a proposal link: estimate on the proposal's total (the approved total once approved). */
export async function quoteFinancing(q: { companyId: string; payOptions: unknown; status: string; acceptedTotalCents: number | null; totals: { totalCents: number } }) {
  const c = await db.company.findUnique({ where: { id: q.companyId }, select: { payments: true } });
  const s = paymentSettingsOf(c?.payments);
  if (q.status !== "sent" && q.status !== "accepted") return null;
  return financingOffer(s, payOptionsOf(q.payOptions, s.deposit), q.acceptedTotalCents ?? q.totals.totalCents);
}

/** "Check my rate": logs it for the office (once an hour per proposal) and returns the Acorn link. */
export async function openFinancing(token: string) {
  const { quoteByToken } = await import("./quotes");
  const q = await quoteByToken(token);
  if (!q) return null;
  const offer = await quoteFinancing(q);
  if (!offer) return null;
  const s = paymentSettingsOf(q.company.payments);
  const recent = await db.activity.findFirst({ where: { type: "financing_opened", quoteId: q.id, createdAt: { gte: new Date(Date.now() - 3_600_000) } } });
  if (!recent) {
    await recordActivity(db, SYSTEM("Customer"), { type: "financing_opened", jobId: q.jobId, quoteId: q.id, customerId: q.job.customerId, body: `${q.job.customer?.name ?? "The customer"} opened financing (Acorn) on proposal ${q.number} for ${formatCents(q.acceptedTotalCents ?? q.totals.totalCents)}` });
    const { flushOutboxSoon } = await import("./outbox");
    await flushOutboxSoon();
  }
  return s.acornLink;
}

/** Bulldog's Financing list: who opened financing and what Acorn said, newest first, one row per customer. */
export async function financingList(actor: Actor, companyId: string) {
  await remodelCompany(actor, companyId);
  const rows = await db.activity.findMany({
    where: { type: { in: ["financing_opened", "financing"] }, job: { companyId } },
    orderBy: { createdAt: "desc" },
    take: 500,
    include: { customer: { select: { id: true, name: true } }, job: { select: { id: true, title: true, number: true } } },
  });
  const byCustomer = new Map<string, { customer: { id: string; name: string } | null; job: { id: string; title: string; number: string | null } | null; quoteId: string | null; status: string; amountDollars: number | null; at: Date; opened: Date | null; updates: number }>();
  for (const r of rows) {
    const key = r.customerId ?? r.jobId ?? r.id;
    const data = (r.data ?? {}) as { status?: string; amountDollars?: number | null };
    const cur = byCustomer.get(key);
    if (!cur) {
      byCustomer.set(key, { customer: r.customer, job: r.job, quoteId: r.quoteId, status: r.type === "financing" ? (data.status ?? "update") : "opened", amountDollars: r.type === "financing" ? (data.amountDollars ?? null) : null, at: r.createdAt, opened: r.type === "financing_opened" ? r.createdAt : null, updates: r.type === "financing" ? 1 : 0 });
    } else {
      if (r.type === "financing_opened" && !cur.opened) cur.opened = r.createdAt;
      if (r.type === "financing") cur.updates++;
    }
  }
  return [...byCustomer.values()];
}

// ---------- refunds ----------

/**
 * Owner: refunds part or all of an online payment through Stripe. The convenience fee stays with the company; the
 * refunded amount stops counting as paid, so the invoice owes it again.
 */
export async function refundPayment(actor: Actor, paymentId: string, amountCents: number) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner refunds payments");
  const p = await db.invoicePayment.findUnique({ where: { id: paymentId }, include: { invoice: true } });
  if (!p || !canWorkIn(actor, p.invoice.companyId)) throw new NotFoundError("Payment not found");
  if (!p.checkoutId) throw new ValidationError("Only online payments are refunded here. Refund other payments the way they were paid, then remove the payment.");
  const checkout = await db.paymentCheckout.findUnique({ where: { id: p.checkoutId } });
  if (!checkout?.paymentIntentId) throw new ValidationError("Stripe didn't give this payment an id to refund; refund it in Stripe's dashboard");
  const left = p.amountCents - p.refundedCents;
  if (!Number.isInteger(amountCents) || amountCents < 1) throw new ValidationError("Enter the amount to refund");
  if (amountCents > left) throw new ValidationError(`At most ${formatCents(left, { cents: true })} can be refunded`);
  const client = getStripeClient();
  if (!client) throw new ValidationError("Stripe isn't connected");
  // Claim the amount first so two clicks can't refund twice.
  const claimed = await db.invoicePayment.updateMany({ where: { id: p.id, refundedCents: p.refundedCents }, data: { refundedCents: p.refundedCents + amountCents } });
  if (!claimed.count) throw new ValidationError("This payment just changed; reload and try again");
  try {
    await client.refund(checkout.paymentIntentId, amountCents, { invoiceId: p.invoiceId, paymentId: p.id });
  } catch (e) {
    await db.invoicePayment.update({ where: { id: p.id }, data: { refundedCents: p.refundedCents } });
    console.error("[refund]", e);
    throw new ValidationError(e instanceof Error ? `Stripe didn't refund it: ${e.message}` : "Stripe didn't refund it");
  }
  await recordActivity(db, actor, { type: "payment_refunded", jobId: p.invoice.jobId, body: `Refunded ${formatCents(amountCents, { cents: true })} of a ${formatCents(p.amountCents, { cents: true })} online payment on ${p.invoice.number}` });
}

/** Whether approving this proposal leads straight to paying the deposit online ("Approve & Pay" on the customer's page). */
export async function quotePaysOnline(q: { companyId: string; payOptions: unknown }) {
  const c = await db.company.findUnique({ where: { id: q.companyId }, select: { payments: true } });
  const s = paymentSettingsOf(c?.payments);
  return methodsFor(s, payOptionsOf(q.payOptions, s.deposit), Boolean(getStripeClient())).length > 0;
}

/** What the "Payment Requested" banner asks for: the office's latest unpaid payment request, else the balance. */
export async function requestedCents(inv: { id: string; balanceCents: number }) {
  const m = await db.outboundMessage.findFirst({ where: { kind: "payment_request", recordId: inv.id, status: "sent", paidPaymentId: null, amountCents: { not: null } }, orderBy: { sentAt: "desc" } });
  const asked = m?.amountCents ?? inv.balanceCents;
  return Math.max(0, Math.min(asked, inv.balanceCents));
}
