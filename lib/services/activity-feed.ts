// The Activity page (DripJobs "Activity"; the owner's audit trail): everything logged on the company's records, newest
// first. Bulldog: deals and jobs. Degree: leads and service jobs. Read-only; entries are written by the services as things
// happen (recordActivity).

import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { ForbiddenError, runsService, type Actor } from "./actor";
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

/** Degree's filter groups. */
export const SERVICE_FEED_KINDS = {
  notes: { label: "Notes", types: ["note"] },
  leads: { label: "Leads and stages", types: ["assigned", "web_form", "booking_request", "booking_declined"], prefixes: ["lead_", "stage_"] },
  estimates: { label: "Estimates", types: ["change_requested", "option_selected", "financing", "financing_clicked", "fresh_link_requested"], prefixes: ["proposal_", "estimate_", "deposit_", "terms_"] },
  visits: { label: "Visits", prefixes: ["visit"] },
  money: { label: "Jobs and payments", types: ["service_fee"], prefixes: ["payment_", "invoice_", "plan_", "job_", "quickbooks_"] },
  texts: { label: "Texts", types: ["text"], prefixes: ["sms_"] },
} as const;
export type ServiceFeedKind = keyof typeof SERVICE_FEED_KINDS;

type KindDef = { label: string; types?: readonly string[]; prefixes?: readonly string[] };
export function feedKinds(companyKind: "service" | "remodel"): Record<string, KindDef> {
  return companyKind === "service" ? SERVICE_FEED_KINDS : FEED_KINDS;
}

/** People to filter by: Bulldog's office and owner; Degree also its techs. */
export async function feedUsers(actor: Actor, company: { id: string; kind: "service" | "remodel" }) {
  requireCompany(actor, company.id);
  const roles = company.kind === "service" ? [{ role: "owner" as const }, { role: "tech" as const }] : [{ role: "owner" as const }];
  return db.user.findMany({ where: { active: true, OR: [...roles, { role: "office", companyIds: { has: company.id } }] }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

const PAGE = 100;

export async function activityFeed(actor: Actor, companyId: string, opts: { kind?: string; userId?: string; before?: Date } = {}) {
  requireCompany(actor, companyId);
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId }, select: { id: true, kind: true } });
  if (company.kind === "service" && !runsService(actor)) throw new ForbiddenError("You don't have access to that company");
  const k = opts.kind ? feedKinds(company.kind)[opts.kind] : null;
  const typeWhere: Prisma.ActivityWhereInput | null = k ? { OR: [...(k.types ? [{ type: { in: [...k.types] } }] : []), ...(k.prefixes ?? []).map((p) => ({ type: { startsWith: p } }))] } : null;
  const own: Prisma.ActivityWhereInput =
    company.kind === "service" ? { OR: [{ leadId: { not: null } }, { job: { companyId: company.id } }] } : { OR: [{ job: { companyId: company.id, leadId: null } }, { deal: { companyId: company.id } }] };
  const rows = await db.activity.findMany({
    where: {
      AND: [own, ...(typeWhere ? [typeWhere] : []), ...(opts.userId ? [{ userId: opts.userId }] : []), ...(opts.before ? [{ createdAt: { lt: opts.before } }] : [])],
    },
    include: {
      user: { select: { name: true } },
      job: { select: { id: true, number: true, title: true, leadId: true } },
      deal: { select: { id: true, title: true } },
      lead: { select: { id: true, title: true, customer: { select: { name: true } } } },
      customer: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: PAGE + 1,
  });
  return { rows: rows.slice(0, PAGE), more: rows.length > PAGE ? rows[PAGE - 1]!.createdAt : null };
}
