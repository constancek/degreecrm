// Sending a proposal, change order, invoice or crew work order by email or text, now or at a set time (DripJobs "Send"
// with "Tomorrow at"). The office writes the message from a template in the dialog; the tick sends scheduled ones.
// Every message is an OutboundMessage row, which is also the sent log on the record. Delivery goes through
// messaging.ts, so a company in test mode reaches only its test addresses.

import { z } from "zod";
import { db } from "@/lib/db";
import { clientUrl } from "@/lib/env";
import { formatYmd } from "@/lib/format";
import { TEMPLATE_FOR, emailHtml, emailText, fillTemplate, type Channel, type MessageKind } from "@/lib/message-templates";
import { formatCents } from "@/lib/money";
import { normalizePhone } from "@/lib/phone";
import { documentPdf, type PrintDoc } from "@/lib/pdf";
import { tomorrowAt } from "@/lib/eastern";
import { appSettingsOf } from "./app-settings";
import { NotFoundError, SYSTEM, ValidationError, canWorkIn, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { blockedReason, emailReady, sendEmailAs, sendTextAs, templateFor, textClientFor } from "./messaging";

const KIND_NOUN: Record<MessageKind, string> = {
  quote: "Proposal",
  change_order: "Change order",
  change_order_accepted: "Change order confirmation",
  invoice: "Invoice",
  payment_request: "Payment request",
  receipt: "Receipt",
  statement: "Statement",
  work_order: "Work order",
  booking_link: "Booking link",
  quote_updated: "Updated proposal",
  job_scheduled: "Start date",
  job_rescheduled: "New start date",
};
const PDF_KIND: Partial<Record<MessageKind, PrintDoc>> = { quote: "quote", quote_updated: "quote", change_order: "change-order", change_order_accepted: "change-order", invoice: "invoice", payment_request: "invoice", statement: "statement" };
const money = (c: number) => formatCents(c, { cents: true });

type Company = Awaited<ReturnType<typeof db.company.findUniqueOrThrow>>;
type Customer = { name: string; email: string | null; phone: string | null; smsOptOut: boolean } | null;

/** The record, the link the message points at, its keyword values, and who it normally goes to. */
async function subject(actor: Actor, kind: MessageKind, id: string, sender: string) {
  const first = (n: string) => n.trim().split(/\s+/)[0] ?? "";
  const last = (n: string) => n.trim().split(/\s+/).slice(1).join(" ");
  const base = (company: Company, customer: Customer, job: { id: string; title: string; number: string | null }) => ({
    "company-name": company.name,
    "company-phone": company.phone,
    "company-website": company.website,
    "customer-name": customer?.name,
    "first-name": customer ? first(customer.name) : undefined,
    "last-name": customer ? last(customer.name) || undefined : undefined,
    "current-user-name": sender,
    "current-user-email": actor.kind === "user" ? actor.email : undefined,
    "job-name": job.title,
    "job-number": job.number ?? undefined,
  });
  if (kind === "quote" || kind === "quote_updated") {
    const { getQuote } = await import("./quotes");
    const q = await getQuote(actor, id);
    if (q.status !== "draft" && q.status !== "sent") throw new ValidationError(`This proposal is ${q.status}`);
    const values = { ...base(q.company, q.job.customer, q.job), "proposal-number": q.number, "proposal-total": formatCents(q.totals.totalCents, { cents: true }) };
    return { companyId: q.companyId, company: q.company, jobId: q.jobId, number: q.number, link: q.link, customer: q.job.customer as Customer, values };
  }
  if (kind === "change_order" || kind === "change_order_accepted") {
    const { getChangeOrder } = await import("./change-orders");
    const c = await getChangeOrder(actor, id);
    if (kind === "change_order" && c.status !== "draft" && c.status !== "sent") throw new ValidationError(`This change order is ${c.status}`);
    if (kind === "change_order_accepted" && c.status !== "accepted") throw new ValidationError("Send the confirmation once the change order is accepted");
    // {invoice-number}: the change order's own invoice, else the job's latest one that isn't void.
    const inv = c.invoiceId
      ? await db.invoice.findUnique({ where: { id: c.invoiceId }, select: { number: true } })
      : await db.invoice.findFirst({ where: { jobId: c.jobId, status: { not: "void" } }, orderBy: { createdAt: "desc" }, select: { number: true } });
    const values = {
      ...base(c.company, c.job.customer, c.job),
      "change-order-number": c.number,
      "change-order-total": money(c.totals.totalCents),
      "change-order-amount": money(c.totals.totalCents),
      "invoice-number": inv?.number,
    };
    return { companyId: c.companyId, company: c.company, jobId: c.jobId, number: c.number, link: c.link, customer: c.job.customer as Customer, values };
  }
  if (kind === "invoice" || kind === "payment_request") {
    const { getInvoice } = await import("./invoices");
    const inv = await getInvoice(actor, id);
    if (inv.status === "void") throw new ValidationError("This invoice is void");
    if (kind === "payment_request" && inv.balanceCents <= 0) throw new ValidationError("Nothing is owed on this invoice");
    const values = {
      ...base(inv.company, inv.job.customer, inv.job),
      "salesperson-name": sender,
      "invoice-number": inv.number,
      "invoice-balance": money(inv.balanceCents),
      "invoice-due-date": formatYmd(inv.dueOn),
    };
    return { companyId: inv.companyId, company: inv.company, jobId: inv.jobId, number: inv.number, link: inv.link, customer: inv.job.customer as Customer, values, balanceCents: inv.balanceCents };
  }
  if (kind === "receipt") {
    const p = await db.invoicePayment.findUnique({ where: { id }, select: { invoiceId: true, amountCents: true, paidOn: true } });
    if (!p) throw new NotFoundError("Payment not found");
    const { getInvoice } = await import("./invoices");
    const inv = await getInvoice(actor, p.invoiceId);
    const values = {
      ...base(inv.company, inv.job.customer, inv.job),
      "invoice-number": inv.number,
      "invoice-balance": money(inv.balanceCents),
      "payment-amount": money(p.amountCents),
      "payment-date": formatYmd(p.paidOn),
    };
    return { companyId: inv.companyId, company: inv.company, jobId: inv.jobId, number: inv.number, link: inv.link, customer: inv.job.customer as Customer, values, invoiceId: inv.id };
  }
  if (kind === "statement") {
    const { getStatement } = await import("./statements");
    const st = await getStatement(actor, id);
    const period = st.kind === "range" ? `${formatYmd(st.fromOn!)} to ${formatYmd(st.toOn!)}` : `open invoices as of ${formatYmd(st.asOf)}`;
    const noJob = { id: "", title: "", number: null };
    const values = { ...base(st.company, st.customer, noJob), "job-name": undefined, "statement-balance": money(st.totals.balanceCents), "statement-period": period };
    return { companyId: st.company.id, company: st.company, jobId: null, customerId: st.customer.id, number: `for ${st.customer.name}`, link: st.link, customer: st.customer as Customer, values };
  }
  if (kind === "booking_link") {
    const form = await db.bookingForm.findUnique({ where: { id }, include: { company: true } });
    if (!form || !canWorkIn(actor, form.companyId)) throw new NotFoundError("Booking form not found");
    const noJob = { id: "", title: "", number: null };
    return { companyId: form.companyId, company: form.company, jobId: null, number: `(${form.name})`, link: `${clientUrl()}/book/${form.slug}`, customer: null as Customer, values: { ...base(form.company, null, noJob), "job-name": undefined } };
  }
  if (kind === "job_scheduled" || kind === "job_rescheduled") {
    const job = await db.job.findUnique({ where: { id }, include: { company: true, customer: true, property: true } });
    if (!job || !canWorkIn(actor, job.companyId) || job.company.kind !== "remodel") throw new NotFoundError("Job not found");
    if (!job.customer) throw new ValidationError("This job has no customer");
    if (!job.startDate) throw new ValidationError("Set the job's start date first");
    const p = job.property;
    const values = {
      ...base(job.company, job.customer, job),
      "job-date": new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric" }).format(new Date(`${job.startDate}T12:00:00Z`)),
      "job-location": p ? [p.street, p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : undefined,
    };
    return { companyId: job.companyId, company: job.company, jobId: job.id, number: `for ${job.number ?? job.title}`, link: "", customer: job.customer as Customer, values };
  }
  // Crew work order: goes to a crew member, by the job's secret link.
  const job = await db.job.findUnique({ where: { id }, include: { company: true } });
  if (!job || !canWorkIn(actor, job.companyId) || job.company.kind !== "remodel") throw new NotFoundError("Job not found");
  if (!job.workOrderToken) throw new ValidationError("Make the crew link first (Work order page)");
  return { companyId: job.companyId, company: job.company, jobId: job.id, number: job.number, link: `${clientUrl()}/wo/${job.workOrderToken}`, customer: null, values: base(job.company, null, job) };
}

const senderName = (actor: Actor) => (actor.kind === "user" ? actor.name : actor.label);

const INVOICE_KINDS = new Set<MessageKind>(["invoice", "payment_request", "receipt", "statement"]);

/** What the Send dialog starts with: the template filled in, the customer's address, and anything that blocks sending. */
export async function composeMessage(actor: Actor, kind: MessageKind, id: string, channel: Channel) {
  const key = TEMPLATE_FOR[kind]?.[channel];
  if (!key) throw new ValidationError(`${KIND_NOUN[kind]}s can't go by ${channel === "email" ? "email" : "text"}`);
  const s = await subject(actor, kind, id, senderName(actor));
  const t = await templateFor(s.companyId, key);
  const times = await appSettingsOf(s.companyId);
  // The sender's own signature (My profile) is in the message from the start, so they see it and can change it.
  const signature = channel === "email" && actor.kind === "user" ? ((await db.user.findUnique({ where: { id: actor.id }, select: { emailSignature: true } }))?.emailSignature ?? "") : "";
  const to = channel === "email" ? (s.customer?.email ?? "") : (s.customer?.phone ?? "");
  const problems: string[] = [];
  if (channel === "email") {
    const notReady = emailReady(s.company);
    if (notReady) problems.push(notReady);
  } else {
    if (!textClientFor(s.company)) problems.push(`${s.company.shortName} has no texting number in Settings yet`);
    if (s.customer?.smsOptOut) problems.push("This customer asked not to get texts");
  }
  if (s.company.sendMode !== "live") {
    const allowed = channel === "email" ? s.company.testEmails : s.company.testPhones;
    problems.push(allowed.length ? `Test mode: only ${allowed.join(", ")} can get it` : `Test mode: add a test ${channel === "email" ? "address" : "number"} in Settings first`);
  }
  return {
    to,
    subject: fillTemplate(t.subject, s.values),
    // Button keywords stay: they become the button (email) or the link (text) when it goes out.
    body: [fillTemplate(t.body, s.values), channel === "email" ? signature : ""].filter(Boolean).join("\n\n"),
    /** "Send later" starts here (Eastern): tomorrow at the time in Settings -> App defaults. */
    laterAt: tomorrowAt(INVOICE_KINDS.has(kind) ? times.invoiceSendTime : times.proposalSendTime),
    pdf: Boolean(PDF_KIND[kind]) && channel === "email",
    testMode: s.company.sendMode !== "live",
    problems,
    /** Payment requests: the amount the dialog starts with (the balance). */
    amountCents: kind === "payment_request" ? (s.balanceCents ?? null) : null,
  };
}

const sendInput = z.object({
  channel: z.enum(["email", "sms"]),
  to: z.string().trim().min(1, "Who is it for?").max(200),
  cc: z.string().trim().max(500).default(""),
  subject: z.string().trim().max(200).default(""),
  body: z.string().trim().min(1, "Write the message").max(20_000),
  attachPdf: z.boolean().default(false),
  /** null = now. */
  sendAt: z.date().nullable().default(null),
  /** Payment requests only: how much to ask for. */
  amountCents: z.number().int().nullable().default(null),
});
export type SendInput = z.input<typeof sendInput>;

/** Sends now (and reports a failure right away) or schedules it for the tick. */
export async function sendMessage(actor: Actor, kind: MessageKind, id: string, raw: SendInput, now = new Date()) {
  const input = sendInput.parse(raw);
  if (!TEMPLATE_FOR[kind]?.[input.channel]) throw new ValidationError(`${KIND_NOUN[kind]}s can't go by ${input.channel === "email" ? "email" : "text"}`);
  const s = await subject(actor, kind, id, senderName(actor));
  let amountCents: number | null = null;
  if (kind === "payment_request") {
    amountCents = input.amountCents;
    if (!amountCents || amountCents < 1) throw new ValidationError("How much are you asking for?");
    if (amountCents > (s.balanceCents ?? 0)) throw new ValidationError(`Only ${money(s.balanceCents ?? 0)} is owed on this invoice`);
  }
  let to = input.to;
  const cc = input.cc ? input.cc.split(/[\s,;]+/).filter(Boolean) : [];
  if (input.channel === "email") {
    for (const e of [to, ...cc]) if (!z.string().email().safeParse(e).success) throw new ValidationError(`${e} isn't an email address`);
    if (!input.subject) throw new ValidationError("Give the email a subject");
    const notReady = emailReady(s.company);
    if (notReady) throw new ValidationError(notReady);
  } else {
    const phone = normalizePhone(to);
    if (!phone) throw new ValidationError(`${to} isn't a US phone number`);
    to = phone;
    if (s.customer?.smsOptOut && s.customer.phone === phone) throw new ValidationError("This customer asked not to get texts");
    if (input.body.length > 1600) throw new ValidationError("Texts can be up to 1,600 characters");
    if (!textClientFor(s.company)) throw new ValidationError(`${s.company.shortName} has no texting number in Settings yet`);
  }
  // A booking link goes to whoever the office typed; when that's a contact, their choice about texts counts.
  const contact = kind === "booking_link" ? await db.customer.findFirst({ where: input.channel === "sms" ? { phone: to } : { email: to.toLowerCase() }, orderBy: { createdAt: "asc" }, select: { id: true, smsOptOut: true } }) : null;
  if (input.channel === "sms" && contact?.smsOptOut) throw new ValidationError("This contact asked not to get texts");
  for (const r of [to, ...cc]) {
    const blocked = blockedReason(s.company, input.channel, r);
    if (blocked) throw new ValidationError(blocked);
  }
  const later = input.sendAt && input.sendAt.getTime() > now.getTime() + 60_000;
  if (input.sendAt && !later && input.sendAt.getTime() < now.getTime() - 60_000) throw new ValidationError("Pick a time in the future");
  if (input.sendAt && input.sendAt.getTime() > now.getTime() + 60 * 86_400_000) throw new ValidationError("Schedule up to 60 days ahead");
  const msg = await db.outboundMessage.create({
    data: {
      companyId: s.companyId,
      kind,
      recordId: id,
      jobId: s.jobId,
      customerId: contact?.id ?? null,
      channel: input.channel,
      to,
      cc: cc.join(", "),
      subject: input.channel === "email" ? input.subject : "",
      body: input.body,
      attachPdf: input.channel === "email" && input.attachPdf && Boolean(PDF_KIND[kind]),
      amountCents,
      sendAt: later ? input.sendAt! : now,
      createdById: actor.kind === "user" ? actor.id : null,
    },
  });
  if (later) {
    await recordActivity(db, actor, { ...on(kind, id, s.jobId, contact?.id ?? ("customerId" in s ? s.customerId : undefined)), type: "message_scheduled", body: `${KIND_NOUN[kind]} ${s.number}: ${input.channel === "email" ? "email" : "text"} to ${to} scheduled for ${easternWhen(input.sendAt!)}` });
    return { id: msg.id, scheduled: true };
  }
  const err = await deliverOutbound(msg.id, actor);
  if (err) throw new ValidationError(err);
  return { id: msg.id, scheduled: false };
}

const on = (kind: MessageKind, id: string, jobId: string | null, customerId?: string) => ({ jobId, ...(customerId ? { customerId } : {}), ...(kind === "quote" || kind === "quote_updated" ? { quoteId: id } : kind === "change_order" || kind === "change_order_accepted" ? { changeOrderId: id } : {}) });
const easternWhen = (d: Date) => new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }).format(d);

/** Sends one stored message. Returns the reason when it failed (also stored on the row), else null. */
export async function deliverOutbound(id: string, actor: Actor = SYSTEM("Scheduled send")): Promise<string | null> {
  const claimed = await db.outboundMessage.updateMany({ where: { id, status: "scheduled" }, data: { status: "sending" } });
  if (!claimed.count) return null;
  const m = await db.outboundMessage.findUniqueOrThrow({ where: { id } });
  const kind = m.kind as MessageKind;
  const by = actor.kind === "system" ? SYSTEM(`Scheduled by ${(m.createdById && (await db.user.findUnique({ where: { id: m.createdById } }))?.name) || "the office"}`) : actor;
  try {
    const s = await subject(SYSTEM("Send"), kind, m.recordId, senderName(by));
    // The record opens to the customer the moment its message goes out.
    if (kind === "quote" || kind === "quote_updated") await (await import("./quotes")).markQuoteSent(by, m.recordId);
    else if (kind === "change_order") await (await import("./change-orders")).markChangeOrderSent(by, m.recordId);
    else if (kind === "invoice" || kind === "payment_request") await (await import("./invoices")).markSent(by, m.recordId);
    // The amount is filled in as it goes, so the dialog and the template keep the keyword.
    const body = m.amountCents != null ? fillTemplate(m.body, { "payment-request-amount": money(m.amountCents) }) : m.body;
    const subjectLine = m.amountCents != null ? fillTemplate(m.subject, { "payment-request-amount": money(m.amountCents) }) : m.subject;
    if (m.channel === "sms") {
      await sendTextAs(s.company, { to: m.to, content: emailText(body, s.link) });
    } else {
      const pdfKind = PDF_KIND[kind];
      const attachments = m.attachPdf && pdfKind ? [{ filename: kind === "statement" ? "Statement.pdf" : `${pdfKind === "invoice" ? "Invoice" : KIND_NOUN[kind]} ${s.number}.pdf`, content: await documentPdf(pdfKind, m.recordId) }] : undefined;
      // Receipts: a copy to the company's receipt address (Settings -> Email and texting), when it may get mail.
      const bccTo = kind === "receipt" && s.company.bccOnReceipt && !blockedReason(s.company, "email", s.company.bccOnReceipt) ? [s.company.bccOnReceipt] : undefined;
      await sendEmailAs(s.company, { to: m.to, cc: m.cc ? m.cc.split(", ") : undefined, bcc: bccTo, subject: subjectLine, text: emailText(body, s.link), html: emailHtml(body, s.link), attachments });
    }
    await db.outboundMessage.update({ where: { id }, data: { status: "sent", sentAt: new Date(), error: null } });
    if (kind === "quote_updated") await (await import("./quotes")).resolveRequestsOnUpdate(m.recordId);
    await recordActivity(db, by, { ...on(kind, m.recordId, s.jobId, m.customerId ?? ("customerId" in s ? s.customerId : undefined)), type: m.channel === "email" ? "message_emailed" : "message_texted", body: `${KIND_NOUN[kind]} ${s.number} ${m.channel === "email" ? "emailed" : "texted"} to ${m.to}` });
    return null;
  } catch (e) {
    const reason = e instanceof ValidationError || e instanceof NotFoundError ? e.message : "It didn't go through. Try again, or copy the link and send it yourself.";
    if (!(e instanceof ValidationError || e instanceof NotFoundError)) console.error("[outbound]", e);
    await db.outboundMessage.update({ where: { id }, data: { status: "failed", error: reason } });
    return reason;
  }
}

/** An invoice an approval made (a proposal's deposit, an accepted change order) is emailed to the customer at once, as if the
 *  office pressed Send (template, PDF, test mode and the sender all count). When it can't go, the job's history says why; the
 *  invoice stays sent either way, so the office can send it by hand. */
export async function emailApprovalInvoice(invoiceId: string): Promise<string | null> {
  const auto = SYSTEM("Automatic (approval)");
  try {
    const m = await composeMessage(auto, "invoice", invoiceId, "email");
    if (!m.to) throw new ValidationError("the customer has no email address");
    await sendMessage(auto, "invoice", invoiceId, { channel: "email", to: m.to, subject: m.subject, body: m.body, attachPdf: m.pdf });
    return null;
  } catch (e) {
    const reason = e instanceof ValidationError || e instanceof NotFoundError ? e.message : "it didn't go through";
    if (!(e instanceof ValidationError || e instanceof NotFoundError)) console.error("[approval invoice]", e);
    const inv = await db.invoice.findUnique({ where: { id: invoiceId }, select: { number: true, jobId: true } });
    if (inv) await recordActivity(db, auto, { type: "invoice_not_emailed", jobId: inv.jobId, body: `Invoice ${inv.number} wasn't emailed to the customer: ${reason}. Send it from the invoice page.` });
    return reason;
  }
}

/** emailApprovalInvoice after the response (inside a Next.js request); elsewhere the office sends it from the invoice page. */
export async function emailApprovalInvoiceSoon(invoiceId: string | null | undefined) {
  if (!invoiceId) return;
  try {
    const { after } = await import("next/server");
    after(() => emailApprovalInvoice(invoiceId).then(() => undefined));
  } catch {
    // Outside a request (tests, seed): nothing is sent.
  }
}

/** The tick: sends what is due. */
export async function sendDueMessages(now = new Date(), limit = 20) {
  const due = await db.outboundMessage.findMany({ where: { status: "scheduled", sendAt: { lte: now } }, orderBy: { sendAt: "asc" }, take: limit, select: { id: true } });
  let sent = 0;
  for (const d of due) if (!(await deliverOutbound(d.id))) sent++;
  return { sent, failed: due.length - sent };
}

/** Messages about one record, newest first (the log under the Send buttons). */
export async function messagesFor(actor: Actor, kind: MessageKind, id: string) {
  await subjectAccess(actor, kind, id);
  return db.outboundMessage.findMany({ where: { kind, recordId: id }, orderBy: { createdAt: "desc" }, take: 50 });
}

async function subjectAccess(actor: Actor, kind: MessageKind, id: string) {
  if (kind === "receipt") {
    const p = await db.invoicePayment.findUnique({ where: { id }, select: { invoice: { select: { companyId: true } } } });
    if (!p || !canWorkIn(actor, p.invoice.companyId)) throw new NotFoundError("Not found");
    return p.invoice;
  }
  const table = { quote: db.quote, change_order: db.changeOrder, change_order_accepted: db.changeOrder, invoice: db.invoice, payment_request: db.invoice, statement: db.statement, work_order: db.job, job_scheduled: db.job, job_rescheduled: db.job, booking_link: db.bookingForm, quote_updated: db.quote }[kind] as unknown as { findUnique(a: { where: { id: string }; select: { companyId: true } }): Promise<{ companyId: string } | null> };
  const row = await table.findUnique({ where: { id }, select: { companyId: true } });
  if (!row || !canWorkIn(actor, row.companyId)) throw new NotFoundError("Not found");
  return row;
}

/** Stops a scheduled message before it goes. */
export async function cancelMessage(actor: Actor, messageId: string) {
  const m = await db.outboundMessage.findUnique({ where: { id: messageId } });
  if (!m || !canWorkIn(actor, m.companyId)) throw new NotFoundError("Message not found");
  const done = await db.outboundMessage.updateMany({ where: { id: messageId, status: "scheduled" }, data: { status: "cancelled" } });
  if (!done.count) throw new ValidationError("It already went out");
  await recordActivity(db, actor, { ...on(m.kind as MessageKind, m.recordId, m.jobId ?? ""), jobId: m.jobId, type: "message_cancelled", body: `Scheduled ${m.channel === "email" ? "email" : "text"} to ${m.to} cancelled` });
}


/** "Email a receipt" when a payment is recorded (see sendReceipt). */
export const emailReceipt = (actor: Actor, paymentId: string) => sendReceipt(actor, paymentId, "email");

/**
 * Sends the receipt template (email or text) to the customer, now. Never throws: a receipt that can't go is logged under
 * the payment (status failed, with the reason), and the reason is returned.
 */
export async function sendReceipt(actor: Actor, paymentId: string, channel: "email" | "sms"): Promise<string | null> {
  let to = "";
  try {
    const c = await composeMessage(actor, "receipt", paymentId, channel);
    to = c.to;
    if (!c.to) throw new ValidationError(channel === "email" ? "This customer has no email address" : "This customer has no phone number");
    await sendMessage(actor, "receipt", paymentId, { channel, to: c.to, subject: c.subject, body: c.body });
    return null;
  } catch (e) {
    const reason = e instanceof ValidationError || e instanceof NotFoundError ? e.message : "The receipt didn't go through";
    if (!(e instanceof ValidationError || e instanceof NotFoundError)) console.error("[receipt]", e);
    const logged = await db.outboundMessage.findFirst({ where: { kind: "receipt", recordId: paymentId, channel, status: "failed", createdAt: { gte: new Date(Date.now() - 60_000) } } });
    if (!logged) {
      const p = await db.invoicePayment.findUnique({ where: { id: paymentId }, select: { invoice: { select: { companyId: true, jobId: true } } } });
      if (p) await db.outboundMessage.create({ data: { companyId: p.invoice.companyId, kind: "receipt", recordId: paymentId, jobId: p.invoice.jobId, channel, to: to || (channel === "email" ? "(no email)" : "(no phone)"), body: "", status: "failed", error: reason, createdById: actor.kind === "user" ? actor.id : null } });
    }
    return reason;
  }
}

/**
 * "Mark as paid" on a sent payment request (DripJobs Payment Requests): records the payment on the invoice for the amount
 * asked (no more than what's still owed) and ties it to the request.
 */
export async function markRequestPaid(actor: Actor, messageId: string, raw: { paidOn: string; method: string; reference?: string }) {
  const m = await db.outboundMessage.findUnique({ where: { id: messageId } });
  if (!m || m.kind !== "payment_request" || !canWorkIn(actor, m.companyId)) throw new NotFoundError("Payment request not found");
  if (m.paidPaymentId) throw new ValidationError("This request is already marked paid");
  if (m.status !== "sent") throw new ValidationError("Only a request that went out can be marked paid");
  const { getInvoice, recordInvoicePayment } = await import("./invoices");
  const inv = await getInvoice(actor, m.recordId);
  const amountCents = Math.min(m.amountCents ?? 0, inv.balanceCents);
  if (amountCents <= 0) throw new ValidationError("Nothing is owed on this invoice");
  const p = await recordInvoicePayment(actor, m.recordId, { amountCents, paidOn: raw.paidOn, method: raw.method as Parameters<typeof recordInvoicePayment>[2]["method"], reference: raw.reference ?? "" });
  await db.outboundMessage.update({ where: { id: messageId }, data: { paidPaymentId: p.id } });
  return p;
}
