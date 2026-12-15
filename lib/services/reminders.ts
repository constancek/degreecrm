// Bulldog automatic reminders and review requests (Phase 6 part 2). Each kind has a company switch and timing in
// Settings -> Automatic messages (Company.autoConfig, lib/auto-messages.ts); all start switched off.
//
//   appointment_reminders  estimate visits (Deal.appointmentAt) and Appointment rows, `hoursBefore` the start
//   job_reminders          remodel jobs with a start date, `daysBefore` it, from `sendHour` Eastern
//   invoice_reminders      sent invoices with a balance, `daysAfterDue` past due, again every `repeatDays`, up to `maxReminders`
//   review_requests        jobs set to Completed, `daysAfter` (only jobs completed in the last 30 days), needs the review link
//
// The tick calls `runReminders` (every 5 minutes). Each message is claimed once through AutoMessageLog (kind + record +
// key, e.g. the appointment time it was for), so a reminder never goes twice and a rescheduled appointment gets a new one.
// Everything goes out 9 am–8 pm Eastern, Monday–Saturday, through messaging.ts (test mode reaches test addresses only),
// honours the contact's opt-outs (reminders, all emails, texts) and is logged as an OutboundMessage on the contact.

import { db } from "@/lib/db";
import { clientUrl } from "@/lib/env";
import { autoConfig, autoOn, optOutReason, type AutoKind } from "@/lib/auto-messages";
import { emailHtml, emailText, fillTemplate, type TemplateKey } from "@/lib/message-templates";
import { invoiceSums } from "@/lib/invoice-labels";
import { formatCents } from "@/lib/money";
import { formatYmd } from "@/lib/format";
import { normalizePhone } from "@/lib/phone";
import { SYSTEM, ValidationError } from "./actor";
import { recordActivity } from "./activity";
import { keywordValues } from "./appointments";
import { textAllowedAt } from "./automations";
import { addDaysYmd, easternYmd } from "./dispatch";
import { unsubscribeLink } from "./drips";
import { invoiceLink } from "./invoices";
import { sendEmailAs, sendTextAs, templateFor } from "./messaging";

type Company = Awaited<ReturnType<typeof db.company.findUniqueOrThrow>>;
type Customer = { id: string; name: string; email: string | null; phone: string | null; smsOptOut: boolean; dripsOff: boolean; blastsOff: boolean; remindersOff: boolean; emailOptOut: boolean; emailSuppressed: boolean };

const KIND_TEMPLATES: Record<Exclude<AutoKind, "drips">, { email: TemplateKey; sms: TemplateKey; outbound: string; label: string }> = {
  appointment_reminders: { email: "appointment_reminder_email", sms: "appointment_reminder_sms", outbound: "reminder", label: "Appointment reminder" },
  job_reminders: { email: "job_reminder_email", sms: "job_reminder_sms", outbound: "reminder", label: "Job reminder" },
  invoice_reminders: { email: "invoice_reminder_email", sms: "invoice_reminder_sms", outbound: "reminder", label: "Invoice reminder" },
  review_requests: { email: "review_request_email", sms: "review_request_sms", outbound: "review_request", label: "Review request" },
  change_request_replies: { email: "change_request_email", sms: "change_request_sms", outbound: "change_request", label: "Change request reply" },
  // Email only (autoConfig keeps sms off), so the text template is never used.
  financing_updates: { email: "financing_offers_email", sms: "change_request_sms", outbound: "financing", label: "Financing update" },
};

const first = (n: string) => n.trim().split(/\s+/)[0] ?? "";
const base = (company: Company, c: { name: string }) => ({
  "company-name": company.name,
  "company-phone": company.phone,
  "company-website": company.website,
  "customer-name": c.name,
  "first-name": first(c.name),
  "last-name": c.name.trim().split(/\s+/).slice(1).join(" ") || undefined,
  "current-user-name": company.name,
});

type Job = { kind: Exclude<AutoKind, "drips">; recordId: string; key: string; customer: Customer; values: Record<string, string | undefined>; link: string; jobId: string | null; dealId?: string | null; activityJobId?: string | null; outboundRecordId: string; /** Instead of the kind's usual email. */ emailTemplate?: TemplateKey };

/** Claims, sends and logs one automatic message. Returns "sent" / "skipped" / "taken" (someone else had it). */
async function deliver(company: Company, j: Job, now: Date): Promise<"sent" | "skipped" | "taken"> {
  try {
    await db.autoMessageLog.create({ data: { companyId: company.id, kind: j.kind, recordId: j.recordId, key: j.key, status: "running" } });
  } catch {
    return "taken";
  }
  const cfg = autoConfig(company.autoConfig)[j.kind];
  const t = KIND_TEMPLATES[j.kind];
  const optKind = j.kind.endsWith("_reminders") ? "reminder" : "other";
  const c = j.customer;
  const notes: string[] = [];
  let sent = 0;
  const log = (channel: "email" | "sms", to: string, subject: string, body: string, error: string | null) =>
    db.outboundMessage.create({ data: { companyId: company.id, kind: t.outbound, recordId: j.outboundRecordId, jobId: j.jobId, customerId: c.id, channel, to: to || "(none)", subject, body, sendAt: now, status: error ? "failed" : "sent", error, sentAt: error ? null : now } });

  if (cfg.email) {
    const why = optOutReason(c, "email", optKind) ?? (c.email ? null : "no email address");
    if (why) notes.push(`Email not sent: ${why}`);
    else {
      const tpl = await templateFor(company.id, j.emailTemplate ?? t.email);
      const subject = fillTemplate(tpl.subject, j.values);
      const filled = fillTemplate(tpl.body, j.values);
      const unsub = unsubscribeLink(c.id, company.id);
      try {
        await sendEmailAs(company, {
          to: c.email!,
          subject,
          text: `${emailText(filled, j.link)}\n\nEmail preferences: ${unsub}`,
          html: `${emailHtml(filled, j.link)}<p style="font-family:Arial,sans-serif;font-size:12px;color:#6b7280">Don't want these emails? <a href="${unsub}" style="color:#6b7280">Email preferences</a></p>`,
        });
        await log("email", c.email!, subject, emailText(filled, j.link), null);
        sent++;
        notes.push("Emailed");
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!(e instanceof ValidationError)) console.error("[reminder email]", j.kind, j.recordId, e);
        await log("email", c.email!, subject, filled, msg.slice(0, 500));
        notes.push(`Email not sent: ${msg}`);
      }
    }
  }
  if (cfg.sms) {
    const phone = normalizePhone(c.phone) ?? "";
    const why = optOutReason(c, "sms", optKind) ?? (phone ? null : "no phone number");
    if (why) notes.push(`Text not sent: ${why}`);
    else {
      let body = emailText(fillTemplate((await templateFor(company.id, t.sms)).body, j.values), j.link);
      if (!/\bstop\b/i.test(body)) body = `${body} Reply STOP to opt out.`;
      try {
        await sendTextAs(company, { to: phone, content: body });
        await log("sms", phone, "", body, null);
        sent++;
        notes.push("Texted");
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (!(e instanceof ValidationError)) console.error("[reminder text]", j.kind, j.recordId, e);
        await log("sms", phone, "", body, msg.slice(0, 500));
        notes.push(`Text not sent: ${msg}`);
      }
    }
  }
  const note = notes.join(". ") || "Nothing to send (email and text both off)";
  await db.autoMessageLog.update({ where: { kind_recordId_key: { kind: j.kind, recordId: j.recordId, key: j.key } }, data: { status: sent ? "sent" : "skipped", note: note.slice(0, 500) } });
  await recordActivity(db, SYSTEM(t.label), { type: "auto_message", customerId: c.id, dealId: j.dealId ?? undefined, jobId: j.activityJobId ?? undefined, body: `${t.label}: ${note}` });
  return sent ? "sent" : "skipped";
}

const custSelect = { id: true, name: true, email: true, phone: true, smsOptOut: true, dripsOff: true, blastsOff: true, remindersOff: true, emailOptOut: true, emailSuppressed: true } as const;
const addr = (p: { street: string; city: string; state?: string | null; zip?: string | null } | null) => (p ? [p.street, p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "");

/** What is due right now for one company, per kind (only kinds switched on). */
async function dueFor(company: Company, now: Date): Promise<Job[]> {
  const cfg = autoConfig(company.autoConfig);
  const out: Job[] = [];
  const today = easternYmd(now);

  if (autoOn(company, "appointment_reminders")) {
    const until = new Date(now.getTime() + cfg.appointment_reminders.hoursBefore * 3_600_000);
    const [deals, appts] = await Promise.all([
      db.deal.findMany({ where: { companyId: company.id, archivedAt: null, stage: { not: "won" }, appointmentAt: { gt: now, lte: until } }, include: { customer: { select: custSelect }, property: true, appointmentUser: { select: { name: true } } } }),
      db.appointment.findMany({ where: { companyId: company.id, start: { gt: now, lte: until } }, include: { customer: { select: custSelect }, user: { select: { name: true } } } }),
    ]);
    for (const d of deals) {
      const values = keywordValues({ company, customer: d.customer, type: d.appointmentType || "On-Site Estimate", start: d.appointmentAt!, location: addr(d.property), salesperson: d.appointmentUser?.name ?? d.appointmentWith, sender: company.name });
      out.push({ kind: "appointment_reminders", recordId: `deal:${d.id}`, key: d.appointmentAt!.toISOString(), customer: d.customer, values, link: "", jobId: d.jobId, dealId: d.id, outboundRecordId: d.id });
    }
    for (const a of appts) {
      const location = [[a.street, a.unit].filter(Boolean).join(" "), a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      const values = keywordValues({ company, customer: a.customer, type: a.type, start: a.start, location, salesperson: a.user?.name ?? "", sender: company.name });
      out.push({ kind: "appointment_reminders", recordId: `appointment:${a.id}`, key: a.start.toISOString(), customer: a.customer, values, link: "", jobId: null, outboundRecordId: a.id });
    }
  }

  if (autoOn(company, "job_reminders") && Number(easternHour(now)) >= cfg.job_reminders.sendHour) {
    const startDate = addDaysYmd(today, cfg.job_reminders.daysBefore);
    const jobs = await db.job.findMany({ where: { companyId: company.id, leadId: null, startDate, status: { in: ["scheduled", "unscheduled"] }, customerId: { not: null } }, include: { customer: { select: custSelect }, property: true } });
    for (const j of jobs) {
      const values = { ...base(company, j.customer!), "job-name": j.title, "job-number": j.number ?? undefined, "job-start-date": LONG.format(new Date(`${j.startDate}T12:00:00Z`)), "job-location": addr(j.property) || undefined };
      out.push({ kind: "job_reminders", recordId: `job:${j.id}`, key: j.startDate!, customer: j.customer!, values, link: "", jobId: j.id, activityJobId: j.id, outboundRecordId: j.id });
    }
  }

  if (autoOn(company, "invoice_reminders")) {
    const c = cfg.invoice_reminders;
    const latestDue = addDaysYmd(today, -c.daysAfterDue);
    const invoices = await db.invoice.findMany({ where: { companyId: company.id, status: "sent", dueOn: { lte: latestDue } }, include: { items: true, payments: true, adjustments: true, job: { include: { customer: { select: custSelect } } } } });
    for (const inv of invoices) {
      if (!inv.job.customer) continue;
      const sums = invoiceSums(inv, today);
      if (sums.balanceCents <= 0) continue;
      const done = await db.autoMessageLog.count({ where: { kind: "invoice_reminders", recordId: `invoice:${inv.id}` } });
      if (done >= c.maxReminders) continue;
      if (addDaysYmd(inv.dueOn, c.daysAfterDue + done * c.repeatDays) > today) continue;
      const values = { ...base(company, inv.job.customer), "job-name": inv.job.title, "job-number": inv.job.number ?? undefined, "invoice-number": inv.number, "invoice-balance": formatCents(sums.balanceCents, { cents: true }), "invoice-due-date": formatYmd(inv.dueOn, now) };
      out.push({ kind: "invoice_reminders", recordId: `invoice:${inv.id}`, key: String(done + 1), customer: inv.job.customer, values, link: invoiceLink(inv.token), jobId: inv.jobId, activityJobId: inv.jobId, outboundRecordId: inv.id });
    }
  }

  if (autoOn(company, "review_requests") && company.reviewUrl) {
    const before = new Date(now.getTime() - cfg.review_requests.daysAfter * 86_400_000);
    const jobs = await db.job.findMany({ where: { companyId: company.id, leadId: null, status: "completed", completedAt: { lte: before, gte: new Date(now.getTime() - 30 * 86_400_000) }, customerId: { not: null } }, include: { customer: { select: custSelect } } });
    for (const j of jobs) {
      const values = { ...base(company, j.customer!), "job-name": j.title, "job-number": j.number ?? undefined };
      out.push({ kind: "review_requests", recordId: `job:${j.id}`, key: "1", customer: j.customer!, values, link: company.reviewUrl, jobId: j.id, activityJobId: j.id, outboundRecordId: j.id });
    }
  }
  return out;
}

const LONG = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" });
const HOUR = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false });
const easternHour = (d: Date) => Number(HOUR.format(d)) % 24;

/** Tick: sends every due reminder / review request of every Bulldog company. Only 9 am–8 pm Eastern, Monday–Saturday. */
export async function runReminders(now = new Date()) {
  if (textAllowedAt(now).getTime() > now.getTime()) return 0;
  const companies = await db.company.findMany({ where: { kind: "remodel" } });
  let n = 0;
  for (const company of companies) {
    const due = await dueFor(company, now);
    const already = due.length ? await db.autoMessageLog.findMany({ where: { OR: due.map((d) => ({ kind: d.kind, recordId: d.recordId, key: d.key })) }, select: { kind: true, recordId: true, key: true } }) : [];
    const seen = new Set(already.map((a) => `${a.kind}|${a.recordId}|${a.key}`));
    for (const d of due) {
      if (seen.has(`${d.kind}|${d.recordId}|${d.key}`)) continue;
      const r = await deliver(company, d, now).catch((e) => (console.error("[reminders]", d.kind, d.recordId, e), "skipped" as const));
      if (r === "sent") n++;
    }
    if (due.some((d) => d.kind === "invoice_reminders")) {
      const ids = due.filter((d) => d.kind === "invoice_reminders").map((d) => d.outboundRecordId);
      await db.invoice.updateMany({ where: { id: { in: ids } }, data: { remindedAt: now } });
    }
  }
  return n;
}

/**
 * Proposal messages that answer an event right away (not on the tick): the reply to a change request, and Acorn's
 * financing news. Nothing when the kind is switched off; `key` makes each go once. Never throws.
 */
export async function sendQuoteAuto(quoteId: string, o: { kind: "change_request_replies"; key: string; feedback: string } | { kind: "financing_updates"; key: "offers" | "approved" }, now = new Date()) {
  try {
    const q = await db.quote.findUnique({ where: { id: quoteId }, include: { company: true, job: { include: { customer: { select: custSelect } } } } });
    if (!q?.job.customer || q.company.kind !== "remodel" || !autoOn(q.company, o.kind)) return "off" as const;
    const c = q.job.customer;
    const values = { ...base(q.company, c), "job-name": q.job.title, "job-number": q.job.number ?? undefined, "proposal-number": q.number, ...(o.kind === "change_request_replies" ? { feedback: o.feedback } : {}) };
    const emailTemplate: TemplateKey | undefined = o.kind !== "financing_updates" || o.key === "offers" ? undefined : q.status === "accepted" ? "financing_approved_accepted_email" : "financing_approved_pending_email";
    return await deliver(q.company, { kind: o.kind, recordId: `quote:${q.id}`, key: o.key, customer: c, values, link: `${clientUrl()}/q/${q.token}`, jobId: q.jobId, activityJobId: q.jobId, outboundRecordId: q.id, emailTemplate }, now);
  } catch (e) {
    console.error("[auto message]", o.kind, quoteId, e);
    return "skipped" as const;
  }
}

/** What went out (or was skipped) for one record, newest first: for the record's page. */
export function autoMessagesFor(recordId: string) {
  return db.autoMessageLog.findMany({ where: { recordId }, orderBy: { createdAt: "desc" }, take: 20 });
}
