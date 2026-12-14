// Bulldog's Activity page (DripJobs "Activity"): everything logged on the company's deals and jobs, newest first.
// Read-only; entries are written by the services as things happen (recordActivity).

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { Actor } from "./actor";
import { requireCompany } from "./companies";

/** Filter groups by activity type prefix. */
export const FEED_KINDS = {
  notes: { label: "Notes", types: ["note"] },
  sales: { label: "Deals", prefixes: ["deal_"] },
  proposals: { label: "Proposals", prefixes: ["quote_"] },
  changes: { label: "Change orders", prefixes: ["change_order_"] },
  jobs: { label: "Jobs and schedule", prefixes: ["job_", "po_", "work_", "expense_"] },
  money: { label: "Invoices and payments", prefixes: ["invoice_"] },
  tasks: { label: "Tasks", prefixes: ["task_"] },
} as const;
export type FeedKind = keyof typeof FEED_KINDS;

const PAGE = 100;

export async function activityFeed(actor: Actor, companyId: string, opts: { kind?: FeedKind; userId?: string; before?: Date } = {}) {
  requireCompany(actor, companyId);
  const k = opts.kind ? FEED_KINDS[opts.kind] : null;
  const typeWhere: Prisma.ActivityWhereInput | null = k ? { OR: [...("types" in k ? [{ type: { in: [...k.types] } }] : []), ...("prefixes" in k ? k.prefixes.map((p) => ({ type: { startsWith: p } })) : [])] } : null;
  const rows = await db.activity.findMany({
    where: {
      AND: [
        { OR: [{ job: { companyId, leadId: null } }, { deal: { companyId } }] },
        ...(typeWhere ? [typeWhere] : []),
        ...(opts.userId ? [{ userId: opts.userId }] : []),
        ...(opts.before ? [{ createdAt: { lt: opts.before } }] : []),
      ],
    },
    include: {
      user: { select: { name: true } },
      job: { select: { id: true, number: true, title: true } },
      deal: { select: { id: true, title: true } },
      customer: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: PAGE + 1,
  });
  return { rows: rows.slice(0, PAGE), more: rows.length > PAGE ? rows[PAGE - 1]!.createdAt : null };
}
