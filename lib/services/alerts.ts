// In-app alerts for the office: things customers (or the system for them) did, read straight from the Activity rows
// those actions already write. Nothing extra is stored but each person's "seen up to" time. Nothing is sent.

import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { canWorkIn, runsService, type Actor } from "./actor";
import { listCompanies } from "./companies";
import { NOTIFY_EVENTS, type NotifyEvent } from "@/lib/notify-events";
import { bellExclusions } from "./notify";

/** Activity types that become alerts, with the short wording shown in the list. Only rows with no staff user count. */
export const ALERT_TYPES: Record<string, string> = {
  // Degree (on a lead)
  web_form: "New website request",
  booking_request: "Booking request",
  proposal_viewed: "Estimate opened",
  proposal_signed: "Estimate signed",
  change_requested: "Changes requested on an estimate",
  estimate_declined: "Estimate declined",
  deposit_paid: "Deposit paid",
  payment_received: "Payment received",
  payment_failed: "Payment failed",
  financing: "Financing update",
  fresh_link_requested: "Asked for a new estimate link",
  sms_opt_out: "Opted out of texts",
  // Bulldog (on a proposal, change order or deal)
  quote_viewed: "Proposal opened",
  quote_accepted: "Proposal approved",
  quote_rejected: "Proposal declined",
  quote_change_request: "Changes requested on a proposal",
  change_order_viewed: "Change order opened",
  change_order_accepted: "Change order approved",
  invoice_viewed: "Invoice opened",
  invoice_paid: "Invoice paid",
  invoice_offline_requested: "Will pay another way",
  financing_opened: "Opened financing",
  online_payment_failed: "Online payment failed",
  online_overpaid: "Paid more than owed online",
  // Either company
  automation_alert: "Automation alert",
  email_bounced: "Email didn't reach the customer",
};

/** What this person may see: Degree leads if they run the service side, jobs and deals of the companies they work in. */
async function scope(actor: Actor): Promise<Prisma.ActivityWhereInput | null> {
  if (actor.kind !== "user" || actor.role === "tech") return null;
  const companies = (await listCompanies(actor)).filter((c) => canWorkIn(actor, c.id) && (c.kind !== "service" || runsService(actor)));
  if (!companies.length) return null;
  const ids = companies.map((c) => c.id);
  const or: Prisma.ActivityWhereInput[] = [{ job: { companyId: { in: ids } } }, { deal: { companyId: { in: ids } } }];
  if (runsService(actor)) or.push({ leadId: { not: null } });
  // Each person's "in app" switches and the events a company switched off (Settings -> Notifications).
  const mine = await bellExclusions(actor.id);
  const not: Prisma.ActivityWhereInput[] = [];
  for (const c of companies) {
    const types = c.notifyOff.flatMap((e) => [...(NOTIFY_EVENTS[e as NotifyEvent]?.types ?? [])]);
    if (!types.length) continue;
    not.push({ type: { in: types }, OR: [{ job: { companyId: c.id } }, { deal: { companyId: c.id } }, ...(c.kind === "service" ? [{ leadId: { not: null } }] : [])] });
  }
  const types = Object.keys(ALERT_TYPES).filter((t) => !(mine as string[]).includes(t));
  return { type: { in: types }, userId: null, OR: or, ...(not.length ? { NOT: not } : {}) };
}

async function seenAt(actor: Actor) {
  if (actor.kind !== "user") return null;
  return (await db.user.findUnique({ where: { id: actor.id }, select: { alertsSeenAt: true } }))?.alertsSeenAt ?? null;
}

/** New alerts for the bell. Someone who never opened the list counts the last 7 days. Capped at 99. */
export async function alertCount(actor: Actor, now = new Date()) {
  const where = await scope(actor);
  if (!where) return 0;
  const since = (await seenAt(actor)) ?? new Date(now.getTime() - 7 * 86_400_000);
  return Math.min(99, await db.activity.count({ where: { ...where, createdAt: { gt: since } } }));
}

function hrefOf(a: { leadId: string | null; quoteId: string | null; changeOrderId: string | null; dealId: string | null; jobId: string | null }) {
  if (a.changeOrderId) return `/change-orders/${a.changeOrderId}`;
  if (a.quoteId) return `/quotes/${a.quoteId}`;
  if (a.leadId) return `/leads/${a.leadId}`;
  if (a.dealId) return `/sales/${a.dealId}`;
  if (a.jobId) return `/jobs/${a.jobId}`;
  return null;
}

/** The latest alerts, newest first, each marked new if it came in after the person last looked. */
export async function listAlerts(actor: Actor, take = 50) {
  const where = await scope(actor);
  if (!where) return { items: [], seenAt: null };
  const [rows, seen, companies] = await Promise.all([
    db.activity.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take,
      include: {
        lead: { select: { title: true, customer: { select: { name: true } } } },
        job: { select: { number: true, title: true, company: { select: { shortName: true } }, customer: { select: { name: true } } } },
        deal: { select: { title: true, company: { select: { shortName: true } }, customer: { select: { name: true } } } },
      },
    }),
    seenAt(actor),
    listCompanies(actor),
  ]);
  const serviceName = companies.find((c) => c.kind === "service")?.shortName ?? "";
  const items = rows.map((a) => ({
    id: a.id,
    at: a.createdAt,
    what: ALERT_TYPES[a.type] ?? a.type,
    body: a.body ?? "",
    who: a.lead?.customer.name ?? a.job?.customer?.name ?? a.deal?.customer.name ?? "",
    about: a.lead?.title ?? (a.job ? [a.job.number, a.job.title].filter(Boolean).join(" ") : (a.deal?.title ?? "")),
    company: a.job?.company.shortName ?? a.deal?.company.shortName ?? (a.leadId ? serviceName : ""),
    href: hrefOf(a),
    isNew: !seen || a.createdAt > seen,
  }));
  return { items, seenAt: seen };
}

/** Marks everything up to `upTo` (the newest alert the person saw) as seen; never moves backwards. */
export async function markAlertsSeen(actor: Actor, upTo: Date) {
  if (actor.kind !== "user") return;
  await db.user.updateMany({ where: { id: actor.id, OR: [{ alertsSeenAt: null }, { alertsSeenAt: { lt: upTo } }] }, data: { alertsSeenAt: upTo } });
}
