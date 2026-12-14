import "server-only";
import { db } from "@/lib/db";
import type { CompanyRow } from "./companies";
import { requireCompany } from "./companies";
import { addDaysYmd, easternMidnight } from "./dispatch";
import { isOwner, runsService, type Actor } from "./actor";
import { owedReport } from "./reports";
import { unreadTexts } from "./text-inbox";
import { listVisits } from "./visits";

/** The Home page: what needs attention today for the company picked in the menu. */
export async function homeSummary(actor: Actor, company: CompanyRow, today: string) {
  requireCompany(actor, company.id);
  const owed = isOwner(actor) ? owedReport(actor, company.id, today).then((r) => ({ totalCents: r.totalCents, count: r.rows.length, late: r.rows.filter((x) => x.daysLate > 0).length })) : Promise.resolve(null);
  const jobsInProgress = db.job.count({ where: { companyId: company.id, status: "in_progress" } });

  if (company.kind === "service" && runsService(actor)) {
    const [visits, waiting, unread, inProgress, newLeads, money] = await Promise.all([
      listVisits(actor, { from: easternMidnight(today), to: easternMidnight(addDaysYmd(today, 1)) }),
      db.proposal.findMany({
        where: { status: { in: ["sent", "viewed"] }, lead: { stage: { not: "lost" } } },
        include: { lead: { include: { customer: { select: { name: true } } } } },
        orderBy: { sentAt: "asc" },
        take: 8,
      }),
      unreadTexts(actor),
      jobsInProgress,
      db.lead.count({ where: { stage: "new" } }),
      owed,
    ]);
    return { kind: "service" as const, visits, waiting, unread, inProgress, newLeads, money };
  }

  const me = actor.kind === "user" ? actor.id : null;
  const [openJobs, openJobCount, inProgress, openPos, money, scheduleToday, appointments, tasksDue] = await Promise.all([
    db.job.findMany({
      where: { companyId: company.id, leadId: null, status: { notIn: ["completed", "cancelled"] } },
      include: { customer: { select: { name: true } } },
      orderBy: [{ startDate: { sort: "asc", nulls: "last" } }, { createdAt: "desc" }],
      take: 8,
    }),
    db.job.count({ where: { companyId: company.id, leadId: null, status: { notIn: ["completed", "cancelled"] } } }),
    jobsInProgress,
    db.purchaseOrder.count({ where: { companyId: company.id, status: { notIn: ["cancelled", "received"] } } }),
    owed,
    db.jobEvent.findMany({
      where: { companyId: company.id, startDate: { lte: today }, endDate: { gte: today } },
      include: { job: { select: { id: true, number: true, title: true, customer: { select: { name: true } } } } },
      orderBy: [{ startTime: "asc" }],
      take: 20,
    }),
    db.deal.findMany({
      where: { companyId: company.id, appointmentAt: { gte: easternMidnight(today), lt: easternMidnight(addDaysYmd(today, 1)) } },
      include: { customer: { select: { name: true } } },
      orderBy: { appointmentAt: "asc" },
    }),
    db.task.findMany({
      where: { companyId: company.id, doneAt: null, dueOn: { lte: today }, OR: [{ assignedToId: me }, { assignedToId: null }] },
      include: { deal: { select: { id: true, title: true } }, job: { select: { id: true, number: true } } },
      orderBy: [{ dueOn: "asc" }, { createdAt: "asc" }],
      take: 10,
    }),
  ]);
  return { kind: "remodel" as const, openJobs, openJobCount, inProgress, openPos, money, scheduleToday, appointments, tasksDue };
}
