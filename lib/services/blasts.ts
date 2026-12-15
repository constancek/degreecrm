// Bulldog blasts (DripJobs "Blast"): one email and/or text to many contacts at once (newsletters, announcements,
// seasonal offers). Owner only. A blast is a draft until the owner sends it now or schedules it; at that moment the
// audience (contact-list filters) is turned into one BlastRecipient row per contact and channel, so the list is fixed.
// The tick (`runBlasts`) sends pending rows a batch at a time, re-checking each contact's opt-outs at that moment
// ("Opt out of blasts", email/text opt-outs, suppressed email), texting hours (texts wait for 9 am-8 pm ET, Mon-Sat),
// and the blast still being live (Cancel stops what has not gone). Everything goes through messaging.ts (test mode
// reaches test addresses only), carries an unsubscribe link and is logged as OutboundMessage kind "blast".

import { z } from "zod";
import { db } from "@/lib/db";
import { appUrl, clientUrl } from "@/lib/env";
import { DRIP_BUTTONS, optOutReason } from "@/lib/auto-messages";
import { fillTemplate } from "@/lib/message-templates";
import { NotFoundError, SYSTEM, ValidationError, isOwner, type Actor, ForbiddenError } from "./actor";
import { recordActivity } from "./activity";
import { textAllowedAt } from "./automations";
import { requireCompany } from "./companies";
import { customerWhere } from "./customers";
import { dripEmailHtml, sampleValues, unsubscribeLink } from "./drips";
import { emailReady, sendEmailAs, sendTextAs } from "./messaging";
import { randomToken } from "@/lib/crypto";

export const BLAST_METHODS = ["email", "sms", "both"] as const;
export type BlastMethod = (typeof BLAST_METHODS)[number];
/** Keywords a blast can use: only what every contact has (no deal or job). */
export const BLAST_KEYWORDS = [
  "first-name", "last-name", "contact-name", "company-name", "company-phone", "company-website",
  "salesperson-name", "salesperson-first-name", "salesperson-email", "salesperson-phone",
  "view-proposals-button", "view-invoices-button",
] as const;
export const BLAST_STATUS_LABEL: Record<string, string> = { draft: "Draft", scheduled: "Scheduled", sending: "Sending", sent: "Sent", cancelled: "Cancelled" };

export const BLAST_METHOD_LABEL: Record<string, string> = { email: "Email", sms: "Text", both: "Email and text" };
export const BLAST_STATUS_TONE: Record<string, string> = {
  draft: "bg-gray-100 text-gray-700",
  scheduled: "bg-amber-100 text-amber-900",
  sending: "bg-blue-100 text-blue-900",
  sent: "bg-green-100 text-green-900",
  cancelled: "bg-gray-200 text-gray-600",
};

export type Audience = { kind?: string; source?: string; ownerId?: string; tag?: string; withBusiness?: boolean };

const audienceInput = z.object({
  kind: z.string().trim().max(40).optional().default(""),
  source: z.string().trim().max(120).optional().default(""),
  ownerId: z.string().trim().max(40).optional().default(""),
  tag: z.string().trim().max(60).optional().default(""),
  withBusiness: z.boolean().optional().default(false),
});
const blastInput = z.object({
  name: z.string().trim().min(1, "Give the blast a name").max(120),
  method: z.enum(BLAST_METHODS),
  subject: z.string().trim().max(200).default(""),
  body: z.string().max(20_000).default(""),
  smsBody: z.string().max(1_000).default(""),
  audience: audienceInput,
});
export type BlastInput = z.input<typeof blastInput>;

async function ownerIn(actor: Actor, companyId: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner works with blasts");
  requireCompany(actor, companyId);
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company) throw new NotFoundError("Company not found");
  if (company.kind !== "remodel") throw new ValidationError("Blasts are for Bulldog");
  return company;
}

const cleanAudience = (a: z.output<typeof audienceInput>): Audience => ({
  ...(a.kind ? { kind: a.kind } : {}),
  ...(a.source ? { source: a.source } : {}),
  ...(a.ownerId ? { ownerId: a.ownerId } : {}),
  ...(a.tag ? { tag: a.tag } : {}),
  ...(a.withBusiness ? { withBusiness: true } : {}),
});
export const audienceOf = (raw: unknown): Audience => {
  const p = audienceInput.safeParse(raw ?? {});
  return p.success ? cleanAudience(p.data) : {};
};

/** Words for the audience: "Homeowners · Lead source Google · …" or "Every contact". */
export function describeAudience(a: Audience, names: { owner?: string } = {}) {
  const parts = [
    a.kind ? `Contact type ${a.kind}` : "",
    a.source ? `Lead source ${a.source}` : "",
    a.ownerId ? `Salesperson ${names.owner ?? "(someone)"}` : "",
    a.tag ? `Tag ${a.tag}` : "",
    a.withBusiness ? "Only contacts with a business" : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Every active contact";
}

// ---- Audience ----------------------------------------------------------------------------------------

type Contact = { id: string; name: string; email: string | null; phone: string | null; smsOptOut: boolean; dripsOff: boolean; blastsOff: boolean; remindersOff: boolean; emailOptOut: boolean; emailSuppressed: boolean };
const contactSelect = { id: true, name: true, email: true, phone: true, smsOptOut: true, dripsOff: true, blastsOff: true, remindersOff: true, emailOptOut: true, emailSuppressed: true } as const;

async function audienceContacts(actor: Actor, companyId: string, a: Audience): Promise<Contact[]> {
  const where = await customerWhere(actor, { companyKind: "remodel", companyId, ...a });
  return db.customer.findMany({ where, select: contactSelect, orderBy: { name: "asc" } });
}

/** Why this contact can't get this channel, or null. */
const reachable = (c: Contact, channel: "email" | "sms") => optOutReason(c, channel, "blast") ?? (channel === "email" ? (c.email ? null : "no email address") : c.phone ? null : "no phone number");
const channelsOf = (m: string): ("email" | "sms")[] => (m === "both" ? ["email", "sms"] : m === "sms" ? ["sms"] : ["email"]);

/** Owner: who this audience reaches today, per channel, with the first few names. */
export async function previewAudience(actor: Actor, companyId: string, method: string, raw: unknown) {
  await ownerIn(actor, companyId);
  const a = audienceOf(raw);
  const contacts = await audienceContacts(actor, companyId, a);
  const channels = channelsOf(method);
  const reach = { email: 0, sms: 0 };
  const skipped: Record<string, number> = {};
  for (const c of contacts)
    for (const ch of channels) {
      const why = reachable(c, ch);
      if (why) skipped[why] = (skipped[why] ?? 0) + 1;
      else reach[ch]++;
    }
  return { contacts: contacts.length, reach, skipped, sample: contacts.slice(0, 8).map((c) => c.name) };
}

// ---- Setup -------------------------------------------------------------------------------------------

export async function listBlasts(actor: Actor, companyId: string) {
  const company = await ownerIn(actor, companyId);
  const blasts = await db.blast.findMany({ where: { companyId }, orderBy: { createdAt: "desc" }, take: 200 });
  const ids = blasts.map((b) => b.id);
  const [byStatus, opened] = await Promise.all([
    db.blastRecipient.groupBy({ by: ["blastId", "status"], where: { blastId: { in: ids } }, _count: true }),
    db.outboundMessage.groupBy({ by: ["recordId"], where: { kind: "blast", recordId: { in: ids }, channel: "email", status: "sent", openedAt: { not: null } }, _count: true }),
  ]);
  const count = (id: string, s?: string) => byStatus.filter((r) => r.blastId === id && (!s || r.status === s)).reduce((n, r) => n + r._count, 0);
  return {
    sendMode: company.sendMode,
    emailProblem: emailReady(company),
    blasts: blasts.map((b) => ({ ...b, audience: audienceOf(b.audience), total: count(b.id), sent: count(b.id, "sent"), skipped: count(b.id, "skipped"), failed: count(b.id, "failed"), pending: count(b.id, "pending") + count(b.id, "running"), opened: opened.find((o) => o.recordId === b.id)?._count ?? 0 })),
  };
}

export async function getBlast(actor: Actor, companyId: string, id: string) {
  const company = await ownerIn(actor, companyId);
  const b = await db.blast.findFirst({ where: { id, companyId }, include: { recipients: { include: { customer: { select: { id: true, name: true } } }, orderBy: [{ status: "asc" }, { createdAt: "asc" }], take: 500 } } });
  if (!b) throw new NotFoundError("Blast not found");
  const opened = await db.outboundMessage.findMany({ where: { kind: "blast", recordId: id, openedAt: { not: null } }, select: { id: true } });
  const openedIds = new Set(opened.map((o) => o.id));
  const owner = (b.audience as Audience | null)?.ownerId ? await db.user.findUnique({ where: { id: (b.audience as Audience).ownerId! }, select: { name: true } }) : null;
  const counts = await db.blastRecipient.groupBy({ by: ["status"], where: { blastId: id }, _count: true });
  const n = (s: string) => counts.find((c) => c.status === s)?._count ?? 0;
  return {
    blast: { ...b, audience: audienceOf(b.audience), audienceText: describeAudience(audienceOf(b.audience), { owner: owner?.name }) },
    recipients: b.recipients.map((r) => ({ ...r, opened: !!r.messageId && openedIds.has(r.messageId) })),
    counts: { total: counts.reduce((s, c) => s + c._count, 0), sent: n("sent"), skipped: n("skipped"), failed: n("failed"), pending: n("pending") + n("running"), opened: opened.length },
    sendMode: company.sendMode,
    emailProblem: emailReady(company),
  };
}

/** Creates (id null) or edits a draft. */
export async function saveBlast(actor: Actor, companyId: string, id: string | null, raw: BlastInput) {
  await ownerIn(actor, companyId);
  const d = blastInput.parse(raw);
  const data = { name: d.name, method: d.method, subject: d.subject, body: d.body, smsBody: d.smsBody, audience: cleanAudience(d.audience) };
  if (!id) return db.blast.create({ data: { ...data, companyId, createdById: actor.kind === "user" ? actor.id : null, createdByName: actor.kind === "user" ? actor.name : actor.label } });
  const b = await db.blast.findFirst({ where: { id, companyId } });
  if (!b) throw new NotFoundError("Blast not found");
  if (b.status !== "draft") throw new ValidationError("Only a draft can change. Duplicate it to send again.");
  return db.blast.update({ where: { id }, data });
}

function checkContent(b: { method: string; subject: string; body: string; smsBody: string }) {
  if (b.method !== "sms" && (!b.subject.trim() || !b.body.trim())) throw new ValidationError("Write the email's subject and message");
  if (b.method !== "email" && !b.smsBody.trim()) throw new ValidationError("Write the text message");
}

/** Sends now (sendAt empty / past) or at a set time. Fixes the recipient list now. */
export async function sendBlast(actor: Actor, companyId: string, id: string, sendAt: Date | null, now = new Date()) {
  const company = await ownerIn(actor, companyId);
  const b = await db.blast.findFirst({ where: { id, companyId } });
  if (!b) throw new NotFoundError("Blast not found");
  if (b.status !== "draft") throw new ValidationError("This blast was already sent or scheduled");
  checkContent(b);
  if (b.method !== "sms") {
    const problem = emailReady(company);
    if (problem) throw new ValidationError(problem);
  }
  if (sendAt && sendAt.getTime() > now.getTime() + 366 * 86_400_000) throw new ValidationError("Pick a time within a year");
  const contacts = await audienceContacts(actor, companyId, audienceOf(b.audience));
  if (!contacts.length) throw new ValidationError("No contacts match this audience");
  const rows = contacts.flatMap((c) => channelsOf(b.method).map((channel) => ({ blastId: id, customerId: c.id, channel, to: (channel === "email" ? c.email : c.phone) ?? "" })));
  const when = sendAt && sendAt.getTime() > now.getTime() ? sendAt : now;
  await db.$transaction(async (tx) => {
    const claimed = await tx.blast.updateMany({ where: { id, status: "draft" }, data: { status: "scheduled", sendAt: when, scheduledById: actor.kind === "user" ? actor.id : null } });
    if (!claimed.count) throw new ValidationError("This blast was already sent or scheduled");
    await tx.blastRecipient.createMany({ data: rows, skipDuplicates: true });
  });
  return { contacts: contacts.length, sendAt: when };
}

/** Stops a scheduled or sending blast: what has not gone is skipped. */
export async function cancelBlast(actor: Actor, companyId: string, id: string) {
  await ownerIn(actor, companyId);
  const b = await db.blast.findFirst({ where: { id, companyId } });
  if (!b) throw new NotFoundError("Blast not found");
  if (b.status !== "scheduled" && b.status !== "sending") throw new ValidationError("Only a scheduled or sending blast can be cancelled");
  await db.$transaction([
    db.blast.update({ where: { id }, data: { status: "cancelled", finishedAt: new Date() } }),
    db.blastRecipient.updateMany({ where: { blastId: id, status: "pending" }, data: { status: "skipped", note: "Blast cancelled" } }),
  ]);
}

/** A new draft with the same message and audience. */
export async function duplicateBlast(actor: Actor, companyId: string, id: string) {
  await ownerIn(actor, companyId);
  const b = await db.blast.findFirst({ where: { id, companyId } });
  if (!b) throw new NotFoundError("Blast not found");
  return db.blast.create({ data: { companyId, name: `${b.name} (copy)`.slice(0, 120), method: b.method, subject: b.subject, body: b.body, smsBody: b.smsBody, audience: b.audience ?? {}, createdById: actor.kind === "user" ? actor.id : null, createdByName: actor.kind === "user" ? actor.name : actor.label } });
}

/** Drafts and cancelled blasts can be deleted (sent ones stay as the record of what went out). */
export async function deleteBlast(actor: Actor, companyId: string, id: string) {
  await ownerIn(actor, companyId);
  const b = await db.blast.findFirst({ where: { id, companyId } });
  if (!b) throw new NotFoundError("Blast not found");
  if (b.status !== "draft" && b.status !== "cancelled") throw new ValidationError("Only a draft or a cancelled blast can be deleted");
  await db.blast.delete({ where: { id } });
}

/** Owner: the message to the owner's own email / phone, with sample values. Test mode still applies. */
export async function sendTestBlast(actor: Actor, companyId: string, id: string, to: { email?: string; phone?: string }) {
  const company = await ownerIn(actor, companyId);
  const b = await db.blast.findFirst({ where: { id, companyId } });
  if (!b) throw new NotFoundError("Blast not found");
  checkContent(b);
  const v = sampleValues(company, actor);
  const links = Object.fromEntries(Object.keys(DRIP_BUTTONS).map((k) => [k, `${appUrl()}/blasts/${id}`]));
  const out: string[] = [];
  if (b.method !== "sms") {
    if (!to.email) throw new ValidationError("Give an email address for the test");
    const body = fillTemplate(b.body, v);
    await sendEmailAs(company, { to: to.email, subject: `[Test] ${fillTemplate(b.subject, v)}`, text: fillTemplate(body, links), html: dripEmailHtml(body, links, { unsubscribe: `${appUrl()}/blasts/${id}` }) });
    out.push(`email to ${to.email}`);
  }
  if (b.method !== "email") {
    if (!to.phone) throw new ValidationError("Give a phone number for the test");
    await sendTextAs(company, { to: to.phone, content: `[Test] ${fillTemplate(fillTemplate(b.smsBody, v), links)}` });
    out.push(`text to ${to.phone}`);
  }
  return `Test sent: ${out.join(" and ")}`;
}

// ---- Sending (tick) ------------------------------------------------------------------------------------

const first = (n: string) => n.trim().split(/\s+/)[0] ?? "";

async function portalLink(customerId: string, companyId: string) {
  const p = (await db.customerPortal.findFirst({ where: { customerId, companyId, revokedAt: null } })) ?? (await db.customerPortal.create({ data: { customerId, companyId, token: randomToken() } }));
  return `${clientUrl()}/portal/${p.token}`;
}

type Company = NonNullable<Awaited<ReturnType<typeof db.company.findUnique>>>;
type Blast = NonNullable<Awaited<ReturnType<typeof db.blast.findUnique>>>;

async function sendRecipient(blast: Blast, company: Company, r: { id: string; customerId: string; channel: string }, now: Date): Promise<{ status: "sent" | "skipped" | "failed"; note: string; messageId?: string }> {
  const c = await db.customer.findUnique({ where: { id: r.customerId }, select: { ...contactSelect, ownerId: true, archivedAt: true } });
  if (!c) return { status: "skipped", note: "Contact deleted" };
  if (c.archivedAt) return { status: "skipped", note: "Contact archived" };
  const channel = r.channel as "email" | "sms";
  const why = reachable(c, channel);
  if (why) return { status: "skipped", note: why };
  const sales = c.ownerId ? await db.user.findUnique({ where: { id: c.ownerId } }) : null;
  const v: Record<string, string | undefined> = {
    "first-name": first(c.name), "last-name": c.name.trim().split(/\s+/).slice(1).join(" ") || undefined, "contact-name": c.name, "customer-name": c.name,
    "company-name": company.name, "company-phone": company.phone || undefined, "company-website": company.website || undefined,
    "salesperson-name": sales?.name, "salesperson-first-name": sales ? first(sales.name) : undefined, "salesperson-email": sales?.email, "salesperson-phone": sales?.phone ?? undefined,
  };
  const links: Record<string, string> = {};
  const text = `${blast.subject}\n${blast.body}\n${blast.smsBody}`;
  if (text.includes("{view-proposals-button}") || text.includes("{view-invoices-button}")) {
    const portal = await portalLink(c.id, company.id);
    links["view-proposals-button"] = portal;
    links["view-invoices-button"] = portal;
  }
  const unsub = unsubscribeLink(c.id, company.id);
  if (channel === "email") {
    const subject = fillTemplate(blast.subject, v);
    const filled = fillTemplate(blast.body, v);
    const plain = fillTemplate(filled, links);
    const row = await db.outboundMessage.create({ data: { companyId: company.id, kind: "blast", recordId: blast.id, customerId: c.id, channel, to: c.email!, subject, body: plain, sendAt: now, status: "sent", sentAt: now } });
    try {
      await sendEmailAs(company, { to: c.email!, subject, text: `${plain}\n\nUnsubscribe: ${unsub}`, html: dripEmailHtml(filled, links, { unsubscribe: unsub, pixel: `${clientUrl()}/o/${row.id}` }) });
      return { status: "sent", note: "Emailed", messageId: row.id };
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      await db.outboundMessage.update({ where: { id: row.id }, data: { status: "failed", error: msg, sentAt: null } });
      if (!(err instanceof ValidationError)) console.error("[blast email]", blast.id, err);
      return { status: err instanceof ValidationError ? "skipped" : "failed", note: msg, messageId: row.id };
    }
  }
  let body = fillTemplate(fillTemplate(blast.smsBody, v), links);
  if (!/\bstop\b/i.test(body)) body = `${body} Reply STOP to opt out.`;
  try {
    await sendTextAs(company, { to: c.phone!, content: body });
    const row = await db.outboundMessage.create({ data: { companyId: company.id, kind: "blast", recordId: blast.id, customerId: c.id, channel, to: c.phone!, body, sendAt: now, status: "sent", sentAt: now } });
    return { status: "sent", note: "Texted", messageId: row.id };
  } catch (err) {
    const msg = (err instanceof Error ? err.message : String(err)).slice(0, 500);
    const row = await db.outboundMessage.create({ data: { companyId: company.id, kind: "blast", recordId: blast.id, customerId: c.id, channel, to: c.phone!, body, sendAt: now, status: "failed", error: msg } });
    if (!(err instanceof ValidationError)) console.error("[blast text]", blast.id, err);
    return { status: err instanceof ValidationError ? "skipped" : "failed", note: msg, messageId: row.id };
  }
}

/** Tick: starts blasts whose time came, then sends up to `limit` pending rows. Each row is claimed once. */
export async function runBlasts(now = new Date(), limit = 60) {
  await db.blast.updateMany({ where: { status: "scheduled", sendAt: { lte: now } }, data: { status: "sending", startedAt: now } });
  const textsOk = textAllowedAt(now).getTime() <= now.getTime();
  const due = await db.blastRecipient.findMany({
    where: { status: "pending", blast: { status: "sending" }, ...(textsOk ? {} : { channel: "email" }) },
    orderBy: { createdAt: "asc" },
    take: limit,
    select: { id: true, blastId: true, customerId: true, channel: true },
  });
  const blasts = new Map<string, { blast: Blast; company: Company }>();
  let done = 0;
  for (const r of due) {
    const claimed = await db.blastRecipient.updateMany({ where: { id: r.id, status: "pending" }, data: { status: "running" } });
    if (!claimed.count) continue;
    let ctx = blasts.get(r.blastId);
    if (!ctx) {
      const blast = await db.blast.findUniqueOrThrow({ where: { id: r.blastId } });
      ctx = { blast, company: await db.company.findUniqueOrThrow({ where: { id: blast.companyId } }) };
      blasts.set(r.blastId, ctx);
    }
    try {
      const out = await sendRecipient(ctx.blast, ctx.company, r, now);
      await db.blastRecipient.update({ where: { id: r.id }, data: { status: out.status, note: out.note.slice(0, 500), messageId: out.messageId ?? null, sentAt: out.status === "sent" ? now : null } });
      if (out.status === "sent") await recordActivity(db, SYSTEM(`Blast: ${ctx.blast.name}`), { type: "blast_sent", customerId: r.customerId, body: `${ctx.blast.name}: ${out.note}` });
      done++;
    } catch (err) {
      console.error("[blast]", r.id, err);
      await db.blastRecipient.update({ where: { id: r.id }, data: { status: "failed", note: (err instanceof Error ? err.message : String(err)).slice(0, 500) } });
    }
  }
  // Finished blasts: nothing pending or running.
  const sending = await db.blast.findMany({ where: { status: "sending" }, select: { id: true } });
  for (const b of sending) {
    if (!(await db.blastRecipient.count({ where: { blastId: b.id, status: { in: ["pending", "running"] } } }))) await db.blast.updateMany({ where: { id: b.id, status: "sending" }, data: { status: "sent", finishedAt: now } });
  }
  return done;
}
