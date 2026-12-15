// Degree's shared text inbox: one conversation per customer, with what the office hasn't seen yet.
// Sending and receiving are in messages.ts. Read/unread is shared by the whole office, not per person.

import { db } from "@/lib/db";
import { formatDateTime } from "@/lib/format";
import { ForbiddenError, NotFoundError, runsService, type Actor } from "./actor";
import { sendCustomerText } from "./messages";

function officeOnly(actor: Actor) {
  if (!runsService(actor)) throw new ForbiddenError("Texts are for Degree's office");
}

/** How many customers have texts nobody has opened. */
export async function unreadTexts(actor: Actor): Promise<number> {
  if (!runsService(actor)) return 0;
  const [row] = await db.$queryRaw<{ n: number }[]>`
    SELECT count(DISTINCT m."customerId")::int AS n FROM "Message" m JOIN "Customer" c ON c.id = m."customerId"
    WHERE m."companyId" IS NULL AND m.direction = 'in' AND m."createdAt" > c."textsReadAt"`;
  return row?.n ?? 0;
}

export type Conversation = { customerId: string; name: string; phone: string | null; body: string; direction: string; status: string; createdAt: Date; unread: number };

/** Newest conversation first, up to 200. */
export async function listConversations(actor: Actor, opts: { unread?: boolean; q?: string } = {}): Promise<Conversation[]> {
  officeOnly(actor);
  const q = `%${(opts.q ?? "").trim().replace(/[\\%_]/g, "\\$&")}%`;
  return db.$queryRaw<Conversation[]>`
    SELECT * FROM (
      SELECT DISTINCT ON (m."customerId") m."customerId", c.name, c.phone, m.body, m.direction, m.status, m."createdAt",
        (SELECT count(*)::int FROM "Message" u WHERE u."customerId" = c.id AND u."companyId" IS NULL AND u.direction = 'in' AND u."createdAt" > c."textsReadAt") AS unread
      FROM "Message" m JOIN "Customer" c ON c.id = m."customerId"
      WHERE m."companyId" IS NULL AND (c.name ILIKE ${q} OR EXISTS (SELECT 1 FROM "Message" s WHERE s."customerId" = c.id AND s."companyId" IS NULL AND s.body ILIKE ${q}))
      ORDER BY m."customerId", m."createdAt" DESC
    ) t
    WHERE ${!opts.unread} OR unread > 0
    ORDER BY "createdAt" DESC LIMIT 200`;
}

/** A customer's latest 200 texts, oldest first, ready for the thread. */
export async function customerTexts(customerId: string) {
  const rows = await db.message.findMany({ where: { customerId, companyId: null }, orderBy: { createdAt: "desc" }, take: 200, include: { sentBy: { select: { name: true } } } });
  return rows.reverse().map((m) => ({ id: m.id, direction: m.direction, body: m.body, when: formatDateTime(m.createdAt), at: m.createdAt.toISOString(), status: m.status, by: m.sentBy?.name ?? (m.enrollmentId ? "automatic" : null) }));
}

export async function conversation(actor: Actor, customerId: string) {
  officeOnly(actor);
  const customer = await db.customer.findUnique({ where: { id: customerId }, include: { leads: { orderBy: { lastActivityAt: "desc" }, take: 1, select: { id: true, title: true } } } });
  if (!customer) throw new NotFoundError("Customer not found");
  return { customer, lead: customer.leads[0] ?? null, messages: await customerTexts(customerId) };
}

/** `upTo` is the newest text that was on the screen, so one arriving meanwhile stays unread. */
export async function markTextsRead(actor: Actor, customerId: string, upTo: Date) {
  officeOnly(actor);
  if (Number.isNaN(upTo.getTime())) return;
  await db.customer.updateMany({ where: { id: customerId, textsReadAt: { lt: upTo } }, data: { textsReadAt: upTo } });
}

/** Sends from the company number and files it under the customer's latest lead. */
export async function replyToCustomer(actor: Actor, customerId: string, body: string) {
  const { lead } = await conversation(actor, customerId);
  return sendCustomerText(actor, { customerId, leadId: lead?.id, body });
}
