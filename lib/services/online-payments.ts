// Online payments (Bulldog, DripJobs "Payments"): Settings -> Payments, the customer's Pay buttons on an invoice and on an
// approved proposal (Approve & Pay), Stripe Checkout, and recording what Stripe says was paid. Nothing is charged by the
// office: the customer pays on Stripe's page. Stripe stays in test mode until the owner allows a live key.

import { z } from "zod";
import { db } from "@/lib/db";
import { clientUrl } from "@/lib/env";
import { getStripeClient, type CheckoutSession } from "@/lib/integrations/stripe";
import { formatCents, parseDollars } from "@/lib/money";
import { feeFor, methodsFor, paymentSettingsOf, payOptionsOf, payOptionsSchema, type OnlineMethod, type PayOptions, type PaymentSettings } from "@/lib/payment-options";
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
const strictOptions = z.object({ card: z.boolean(), ach: z.boolean(), alt: z.boolean(), waiveCardFee: z.boolean(), waiveAchFee: z.boolean() });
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
  deposit: strictOptions,
  invoice: strictOptions,
});
export type PaymentSettingsInput = z.input<typeof settingsInput>;

export async function savePaymentSettings(actor: Actor, companyId: string, raw: PaymentSettingsInput) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner changes payment settings");
  await remodelCompany(actor, companyId);
  const input = settingsInput.parse(raw);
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
      const p = await recordInvoicePayment(by, row.invoiceId, { amountCents, paidOn: easternYmd(new Date()), method: row.method === "card" ? "card" : "bank", reference: `Online ${sessionId.slice(-8)}` });
      await db.invoicePayment.update({ where: { id: p.id }, data: { feeCents: row.feeCents, checkoutId: row.id } });
      paymentId = p.id;
    }
    if (amountCents < row.amountCents) {
      await recordActivity(db, by, { type: "online_overpaid", jobId: inv.jobId, body: `${formatCents(row.amountCents - amountCents, { cents: true })} more than was owed on ${inv.number} came in online. Refund it in Stripe.` });
    }
    const done = await db.paymentCheckout.update({ where: { id: row.id }, data: { status: "paid", paymentId } });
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
  return { status: row.status, amountCents: row.amountCents, feeCents: row.feeCents, method: row.method as OnlineMethod };
}

/** Office: the online attempts on an invoice, newest first. */
export async function checkoutsFor(actor: Actor, invoiceId: string) {
  const inv = await db.invoice.findUnique({ where: { id: invoiceId }, select: { companyId: true } });
  if (!inv || !canWorkIn(actor, inv.companyId)) throw new NotFoundError("Invoice not found");
  return db.paymentCheckout.findMany({ where: { invoiceId }, orderBy: { createdAt: "desc" }, take: 20 });
}
