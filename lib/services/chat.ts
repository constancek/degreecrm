// Bulldog chat (DripJobs "Chat"): two-way texting from Bulldog's own number. A conversation per contact shows every
// text with that contact from this company: replies typed here and incoming texts (`Message` rows with companyId) plus
// the automatic / document texts sent through messaging.ts (`OutboundMessage` channel sms: drips, blasts, reminders,
// proposals, invoices, appointment confirmations). Incoming texts reach here when Quo says they were sent to the
// company's `textFrom` number (messages.ts `handleInbound`); Degree's inbox keeps rows with companyId null.
// Read/unread is shared by the office (`ChatRead`, per contact + company). STOP / START from the contact flips their
// text opt-out (the customer row is shared, so it stops texts from both companies: the cautious choice).

import { db } from "@/lib/db";
import { normalizePhone } from "@/lib/phone";
import { ForbiddenError, NotFoundError, SYSTEM, ValidationError, canWorkIn, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { sendTextAs } from "./messaging";
import { START_WORDS, STOP_WORDS } from "./messages";

async function bulldog(actor: Actor, companyId: string) {
  if (actor.kind !== "user" || actor.role === "tech" || !canWorkIn(actor, companyId)) throw new ForbiddenError("Chat is for the office");
  const c = await db.company.findUnique({ where: { id: companyId } });
  if (!c) throw new NotFoundError("Company not found");
  if (c.kind !== "remodel") throw new ValidationError("Chat is for Bulldog (Degree uses Texts)");
  return c;
}

export type ChatRow = { customerId: string; name: string; phone: string | null; body: string; direction: string; status: string; createdAt: Date; unread: number };

/** Contacts with unread texts. */
export async function chatUnread(actor: Actor, companyId: string): Promise<number> {
  if (actor.kind !== "user" || actor.role === "tech" || !canWorkIn(actor, companyId)) return 0;
  const [row] = await db.$queryRaw<{ n: number }[]>`
    SELECT count(DISTINCT m."customerId")::int AS n FROM "Message" m
    LEFT JOIN "ChatRead" r ON r."customerId" = m."customerId" AND r."companyId" = m."companyId"
    WHERE m."companyId" = ${companyId} AND m.direction = 'in' AND m."createdAt" > coalesce(r."readAt", 'epoch'::timestamp)`;
  return row?.n ?? 0;
}

/** Newest conversation first, up to 200. */
export async function chatConversations(actor: Actor, companyId: string, opts: { unread?: boolean; q?: string } = {}): Promise<ChatRow[]> {
  await bulldog(actor, companyId);
  const q = `%${(opts.q ?? "").trim().replace(/[\\%_]/g, "\\$&")}%`;
  return db.$queryRaw<ChatRow[]>`
    WITH t AS (
      SELECT m."customerId", m.body, m.direction, m.status, m."createdAt" FROM "Message" m WHERE m."companyId" = ${companyId}
      UNION ALL
      SELECT coalesce(o."customerId", j."customerId") AS "customerId", o.body, 'out' AS direction, o.status, coalesce(o."sentAt", o."sendAt") AS "createdAt"
      FROM "OutboundMessage" o LEFT JOIN "Job" j ON j.id = o."jobId"
      WHERE o."companyId" = ${companyId} AND o.channel = 'sms' AND o.status IN ('sent', 'failed')
    )
    SELECT * FROM (
      SELECT DISTINCT ON (t."customerId") t."customerId", c.name, c.phone, t.body, t.direction, t.status, t."createdAt",
        (SELECT count(*)::int FROM "Message" u WHERE u."companyId" = ${companyId} AND u."customerId" = c.id AND u.direction = 'in'
          AND u."createdAt" > coalesce((SELECT r."readAt" FROM "ChatRead" r WHERE r."customerId" = c.id AND r."companyId" = ${companyId}), 'epoch'::timestamp)) AS unread
      FROM t JOIN "Customer" c ON c.id = t."customerId"
      WHERE c.name ILIKE ${q} OR c.phone ILIKE ${q} OR EXISTS (SELECT 1 FROM t s WHERE s."customerId" = c.id AND s.body ILIKE ${q})
      ORDER BY t."customerId", t."createdAt" DESC
    ) x
    WHERE ${!opts.unread} OR unread > 0
    ORDER BY "createdAt" DESC LIMIT 200`;
}

export type ChatMessage = { id: string; direction: "in" | "out"; body: string; at: string; status: string; by: string | null };

/** One contact's texts with this company, oldest first (latest 200). */
export async function chatThread(actor: Actor, companyId: string, customerId: string) {
  const company = await bulldog(actor, companyId);
  const customer = await db.customer.findUnique({ where: { id: customerId }, select: { id: true, name: true, phone: true, smsOptOut: true } });
  if (!customer) throw new NotFoundError("Contact not found");
  const jobIds = (await db.job.findMany({ where: { companyId, customerId }, select: { id: true } })).map((j) => j.id);
  const [msgs, outs] = await Promise.all([
    db.message.findMany({ where: { companyId, customerId }, orderBy: { createdAt: "desc" }, take: 200, include: { sentBy: { select: { name: true } } } }),
    db.outboundMessage.findMany({
      where: { companyId, channel: "sms", status: { in: ["sent", "failed"] }, OR: [{ customerId }, { customerId: null, jobId: { in: jobIds } }] },
      orderBy: { sendAt: "desc" },
      take: 200,
    }),
  ]);
  const KIND: Record<string, string> = { drip: "drip", blast: "blast", reminder: "reminder", review_request: "review request", appointment: "appointment" };
  const rows: ChatMessage[] = [
    ...msgs.map((m) => ({ id: m.id, direction: m.direction as "in" | "out", body: m.body, at: m.createdAt.toISOString(), status: m.status, by: m.direction === "out" ? (m.sentBy?.name ?? null) : null })),
    ...outs.map((o) => ({ id: o.id, direction: "out" as const, body: o.body, at: (o.sentAt ?? o.sendAt).toISOString(), status: o.status === "failed" ? "failed" : "sent", by: KIND[o.kind] ? `automatic ${KIND[o.kind]}` : "sent from the CRM" })),
  ]
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(-200);
  const canText = !customer.phone ? "no phone number" : customer.smsOptOut ? "the contact opted out of texts (replied STOP)" : !company.textFrom ? `${company.shortName} has no texting number in Settings yet` : null;
  return { customer, messages: rows, cantText: canText };
}

/** Sends a text from the company's number and keeps it in the conversation. */
export async function sendChat(actor: Actor, companyId: string, customerId: string, rawBody: string) {
  const company = await bulldog(actor, companyId);
  const body = rawBody.trim();
  if (!body) throw new ValidationError("Write a message");
  if (body.length > 1600) throw new ValidationError("Keep it under 1,600 characters");
  const c = await db.customer.findUnique({ where: { id: customerId } });
  if (!c) throw new NotFoundError("Contact not found");
  if (!c.phone) throw new ValidationError("This contact has no phone number");
  if (c.smsOptOut) throw new ValidationError("This contact opted out of texts (replied STOP)");
  const sent = await sendTextAs(company, { to: c.phone, content: body });
  const by = actor.kind === "user" ? actor.id : null;
  await db.message.create({ data: { companyId, customerId, direction: "out", body, status: "sent", quoMessageId: sent.id ?? null, sentById: by } });
  await recordActivity(db, actor, { type: "sms_sent", customerId, ...(await recordFor(companyId, customerId)), body });
  return "Sent.";
}

/** `upTo` = the newest incoming text on screen, so one arriving meanwhile stays unread. */
export async function markChatRead(actor: Actor, companyId: string, customerId: string, upTo: Date) {
  await bulldog(actor, companyId);
  if (Number.isNaN(upTo.getTime())) return;
  const r = await db.chatRead.findUnique({ where: { customerId_companyId: { customerId, companyId } } });
  if (r && r.readAt >= upTo) return;
  await db.chatRead.upsert({ where: { customerId_companyId: { customerId, companyId } }, create: { customerId, companyId, readAt: upTo }, update: { readAt: upTo } });
}

/** An incoming text to a remodel company's number (messages.ts `handleInbound` routes it here). */
export async function chatInbound(company: { id: string; shortName: string }, input: { quoId: string | null; from: string; body: string }) {
  const phone = normalizePhone(input.from);
  if (!phone) return;
  if (input.quoId && (await db.message.findUnique({ where: { quoMessageId: input.quoId } }))) return;
  // Only contacts already in the CRM (as Degree's inbox does).
  const customer = await db.customer.findFirst({ where: { phone }, orderBy: { createdAt: "asc" } });
  if (!customer) return;
  await db.message.create({ data: { companyId: company.id, customerId: customer.id, direction: "in", body: input.body, status: "received", quoMessageId: input.quoId } });
  const word = input.body.trim().toLowerCase();
  const system = SYSTEM("Text message");
  const on = await recordFor(company.id, customer.id);
  if (STOP_WORDS.includes(word)) {
    await db.customer.update({ where: { id: customer.id }, data: { smsOptOut: true } });
    await recordActivity(db, system, { type: "sms_opt_out", customerId: customer.id, ...on, body: `Replied STOP to ${company.shortName}` });
    return;
  }
  if (START_WORDS.includes(word) && customer.smsOptOut) await db.customer.update({ where: { id: customer.id }, data: { smsOptOut: false } });
  await recordActivity(db, system, { type: "sms_received", customerId: customer.id, ...on, body: input.body });
}

/** The contact's latest deal or job with this company, so the activity shows there and notifications know the company. */
async function recordFor(companyId: string, customerId: string) {
  const deal = await db.deal.findFirst({ where: { companyId, customerId, archivedAt: null }, orderBy: { updatedAt: "desc" }, select: { id: true } });
  if (deal) return { dealId: deal.id };
  const job = await db.job.findFirst({ where: { companyId, customerId }, orderBy: { updatedAt: "desc" }, select: { id: true } });
  return job ? { jobId: job.id } : {};
}

/** Which remodel company owns this Quo number, if any. */
export async function remodelCompanyForNumber(to: string | null | undefined) {
  const n = normalizePhone(to ?? "");
  if (!n) return null;
  return db.company.findFirst({ where: { kind: "remodel", textFrom: n }, select: { id: true, shortName: true } });
}
