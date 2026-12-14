import type { Tx } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { actorUserId, type Actor } from "./actor";

export type ActivityInput = {
  type: string;
  body?: string | null;
  data?: Record<string, unknown>;
  leadId?: string | null;
  customerId?: string | null;
  jobId?: string | null;
  dealId?: string | null;
  quoteId?: string | null;
  changeOrderId?: string | null;
};

/** Writes a timeline/audit row and bumps the lead's lastActivityAt. */
export async function recordActivity(tx: Tx, actor: Actor, input: ActivityInput) {
  const data: Record<string, unknown> = { ...input.data };
  if (actor.kind === "system") data.system = actor.label;
  if (actor.kind === "user" && actor.via === "mcp") data.via = "mcp";

  const row = await tx.activity.create({
    data: {
      type: input.type,
      body: input.body ?? null,
      data: Object.keys(data).length ? (data as Prisma.InputJsonValue) : undefined,
      leadId: input.leadId ?? null,
      customerId: input.customerId ?? null,
      jobId: input.jobId ?? null,
      dealId: input.dealId ?? null,
      quoteId: input.quoteId ?? null,
      changeOrderId: input.changeOrderId ?? null,
      userId: actorUserId(actor),
    },
  });
  // Staff notifications (email / text) for customer events go through the outbox.
  const { queueNotification } = await import("./notify");
  await queueNotification(tx, row);
  if (input.leadId) {
    await tx.lead.update({ where: { id: input.leadId }, data: { lastActivityAt: row.createdAt } });
  }
  return row;
}
