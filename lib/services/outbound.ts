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
import { NotFoundError, SYSTEM, ValidationError, canWorkIn, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { blockedReason, emailReady, sendEmailAs, sendTextAs, templateFor, textClientFor } from "./messaging";

const KIND_NOUN: Record<MessageKind, string> = { quote: "Proposal", change_order: "Change order", invoice: "Invoice", work_order: "Work order" };
const PDF_KIND: Partial<Record<MessageKind, PrintDoc>> = { quote: "quote", change_order: "change-order", invoice: "invoice" };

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
  if (kind === "quote") {
    const { getQuote } = await import("./quotes");
    const q = await getQuote(actor, id);
    if (q.status !== "draft" && q.status !== "sent") throw new ValidationError(`This proposal is ${q.status}`);
    const values = { ...base(q.company, q.job.customer, q.job), "proposal-number": q.number, "proposal-total": formatCents(q.totals.totalCents, { cents: true }) };
    return { companyId: q.companyId, company: q.company, jobId: q.jobId, number: q.number, link: q.link, customer: q.job.customer as Customer, values };
  }
  if (kind === "change_order") {
    const { getChangeOrder } = await import("./change-orders");
    const c = await getChangeOrder(actor, id);
    if (c.status !== "draft" && c.status !== "sent") throw new ValidationError(`This change order is ${c.status}`);
    const values = { ...base(c.company, c.job.customer, c.job), "change-order-number": c.number, "change-order-total": formatCents(c.totals.totalCents, { cents: true }) };
    return { companyId: c.companyId, company: c.company, jobId: c.jobId, number: c.number, link: c.link, customer: c.job.customer as Customer, values };
  }
  if (kind === "invoice") {
    const { getInvoice } = await import("./invoices");
    const inv = await getInvoice(actor, id);
    if (inv.status === "void") throw new ValidationError("This invoice is void");
    const values = { ...base(inv.company, inv.job.customer, inv.job), "invoice-number": inv.number, "invoice-balance": formatCents(inv.balanceCents, { cents: true }), "invoice-due-date": formatYmd(inv.dueOn) };
    return { companyId: inv.companyId, company: inv.company, jobId: inv.jobId, number: inv.number, link: inv.link, customer: inv.job.customer as Customer, values };
  }
  // Crew work order: goes to a crew member, by the job's secret link.
  const job = await db.job.findUnique({ where: { id }, include: { company: true } });
  if (!job || !canWorkIn(actor, job.companyId) || job.company.kind !== "remodel") throw new NotFoundError("Job not found");
  if (!job.workOrderToken) throw new ValidationError("Make the crew link first (Work order page)");
  return { companyId: job.companyId, company: job.company, jobId: job.id, number: job.number, link: `${clientUrl()}/wo/${job.workOrderToken}`, customer: null, values: base(job.company, null, job) };
}

const senderName = (actor: Actor) => (actor.kind === "user" ? actor.name : actor.label);

/** What the Send dialog starts with: the template filled in, the customer's address, and anything that blocks sending. */
export async function composeMessage(actor: Actor, kind: MessageKind, id: string, channel: Channel) {
  const s = await subject(actor, kind, id, senderName(actor));
  const t = await templateFor(s.companyId, TEMPLATE_FOR[kind][channel]);
  const to = channel === "email" ? (s.customer?.email ?? "") : (s.customer?.phone ?? "");
  const problems: string[] = [];
  if (channel === "email") {
    const notReady = emailReady(s.company);
    if (notReady) problems.push(notReady);
  } else {
    if (!textClientFor(s.company)) problems.push(`${s.company.shortName} has no texting number in Settings yet`);
    if (s.customer?.smsOptOut) problems.push("This customer asked not to get texts");
  }
  if (s.company.sendMode !== "live") problems.push(`Test mode: only ${channel === "email" ? (s.company.testEmails.join(", ") || "no addresses yet") : (s.company.testPhones.join(", ") || "no numbers yet")} can get it`);
  return {
    to,
    subject: fillTemplate(t.subject, s.values),
    // Button keywords stay: they become the button (email) or the link (text) when it goes out.
    body: fillTemplate(t.body, s.values),
    pdf: Boolean(PDF_KIND[kind]) && channel === "email",
    testMode: s.company.sendMode !== "live",
    problems,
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
});
export type SendInput = z.input<typeof sendInput>;

/** Sends now (and reports a failure right away) or schedules it for the tick. */
export async function sendMessage(actor: Actor, kind: MessageKind, id: string, raw: SendInput, now = new Date()) {
  const input = sendInput.parse(raw);
  const s = await subject(actor, kind, id, senderName(actor));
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
      channel: input.channel,
      to,
      cc: cc.join(", "),
      subject: input.channel === "email" ? input.subject : "",
      body: input.body,
      attachPdf: input.channel === "email" && input.attachPdf && Boolean(PDF_KIND[kind]),
      sendAt: later ? input.sendAt! : now,
      createdById: actor.kind === "user" ? actor.id : null,
    },
  });
  if (later) {
    await recordActivity(db, actor, { ...on(kind, id, s.jobId), type: "message_scheduled", body: `${KIND_NOUN[kind]} ${s.number}: ${input.channel === "email" ? "email" : "text"} to ${to} scheduled for ${easternWhen(input.sendAt!)}` });
    return { id: msg.id, scheduled: true };
  }
  const err = await deliverOutbound(msg.id, actor);
  if (err) throw new ValidationError(err);
  return { id: msg.id, scheduled: false };
}

const on = (kind: MessageKind, id: string, jobId: string) => ({ jobId, ...(kind === "quote" ? { quoteId: id } : kind === "change_order" ? { changeOrderId: id } : {}) });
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
    if (kind === "quote") await (await import("./quotes")).markQuoteSent(by, m.recordId);
    else if (kind === "change_order") await (await import("./change-orders")).markChangeOrderSent(by, m.recordId);
    else if (kind === "invoice") await (await import("./invoices")).markSent(by, m.recordId);
    if (m.channel === "sms") {
      await sendTextAs(s.company, { to: m.to, content: emailText(m.body, s.link) });
    } else {
      const pdfKind = PDF_KIND[kind];
      const attachments = m.attachPdf && pdfKind ? [{ filename: `${KIND_NOUN[kind]} ${s.number}.pdf`, content: await documentPdf(pdfKind, m.recordId) }] : undefined;
      await sendEmailAs(s.company, { to: m.to, cc: m.cc ? m.cc.split(", ") : undefined, subject: m.subject, text: emailText(m.body, s.link), html: emailHtml(m.body, s.link), attachments });
    }
    await db.outboundMessage.update({ where: { id }, data: { status: "sent", sentAt: new Date(), error: null } });
    await recordActivity(db, by, { ...on(kind, m.recordId, s.jobId), type: m.channel === "email" ? "message_emailed" : "message_texted", body: `${KIND_NOUN[kind]} ${s.number} ${m.channel === "email" ? "emailed" : "texted"} to ${m.to}` });
    return null;
  } catch (e) {
    const reason = e instanceof ValidationError || e instanceof NotFoundError ? e.message : "It didn't go through. Try again, or copy the link and send it yourself.";
    if (!(e instanceof ValidationError || e instanceof NotFoundError)) console.error("[outbound]", e);
    await db.outboundMessage.update({ where: { id }, data: { status: "failed", error: reason } });
    return reason;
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
  const table = { quote: db.quote, change_order: db.changeOrder, invoice: db.invoice, work_order: db.job }[kind] as unknown as { findUnique(a: { where: { id: string }; select: { companyId: true } }): Promise<{ companyId: string } | null> };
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

