// Bulldog contact page tabs (DripJobs contact record): Deals, Proposals / Jobs, Appointments, Invoices, Payments, Tasks,
// Attachments, Emails and SMS, each limited to one company. Read only: every list links to the record where it's changed.

import { db } from "@/lib/db";
import { invoiceSums } from "@/lib/invoice-labels";
import { requireCompany } from "./companies";
import { customerAppointments } from "./appointments";
import { getCustomer } from "./customers";
import type { Actor } from "./actor";

export const CONTACT_TABS = ["profile", "deals", "work", "appointments", "invoices", "payments", "tasks", "activity", "files", "emails", "texts"] as const;
export type ContactTab = (typeof CONTACT_TABS)[number];

const TAKE = 200;

/** Everything the tabs list for one contact in one company, with the counts the tab names show. */
export async function contactTabs(actor: Actor, companyId: string, customerId: string, today: string) {
  requireCompany(actor, companyId);
  await getCustomer(actor, customerId);
  const jobWhere = { companyId, customerId };
  const [deals, jobs, quotes, invoices, tasks, files, appointments] = await Promise.all([
    db.deal.findMany({
      where: { companyId, customerId },
      include: { property: { select: { street: true, city: true } }, job: { select: { totalCents: true, status: true } } },
      orderBy: { createdAt: "desc" },
      take: TAKE,
    }),
    db.job.findMany({ where: jobWhere, select: { id: true, number: true, title: true, status: true, totalCents: true, createdAt: true }, orderBy: { createdAt: "desc" }, take: TAKE }),
    db.quote.findMany({
      where: { companyId, job: { customerId } },
      select: { id: true, number: true, status: true, displayName: true, sentAt: true, acceptedTotalCents: true, createdAt: true, job: { select: { id: true, title: true, totalCents: true } } },
      orderBy: { createdAt: "desc" },
      take: TAKE,
    }),
    db.invoice.findMany({
      where: { companyId, job: { customerId } },
      include: { items: true, payments: true, adjustments: true, job: { select: { id: true, title: true } } },
      orderBy: { createdAt: "desc" },
      take: TAKE,
    }),
    db.task.findMany({
      where: { companyId, OR: [{ customerId }, { deal: { customerId } }, { job: { customerId } }] },
      include: { assignedTo: { select: { name: true } }, deal: { select: { id: true, title: true } }, job: { select: { id: true, title: true } } },
      orderBy: [{ doneAt: { sort: "desc", nulls: "first" } }, { dueOn: { sort: "asc", nulls: "last" } }],
      take: TAKE,
    }),
    db.jobFile.findMany({ where: { job: jobWhere }, include: { job: { select: { id: true, title: true } } }, orderBy: { createdAt: "desc" }, take: TAKE }),
    customerAppointments(actor, companyId, customerId),
  ]);

  const bills = invoices.map((inv) => ({ ...inv, sums: invoiceSums(inv, today) }));
  const payments = invoices
    .flatMap((inv) => inv.payments.map((p) => ({ ...p, invoice: { id: inv.id, number: inv.number } })))
    .sort((a, b) => (a.paidOn < b.paidOn ? 1 : a.paidOn > b.paidOn ? -1 : b.createdAt.getTime() - a.createdAt.getTime()));

  // Messages: what this company sent about the contact's jobs, appointments, deals and statements, or to the contact
  // directly (drips; OutboundMessage.customerId).
  // Degree's text inbox (Message) is Degree's own and isn't shown here.
  const statementIds = (await db.statement.findMany({ where: { companyId, customerId }, select: { id: true } })).map((s) => s.id);
  const recordIds = [...appointments.map((a) => a.id), ...deals.map((d) => d.id), ...statementIds];
  const outbound = await db.outboundMessage.findMany({
    where: { companyId, OR: [{ jobId: { in: jobs.map((j) => j.id) } }, { recordId: { in: recordIds } }, { customerId }] },
    orderBy: { createdAt: "desc" },
    take: TAKE,
  });
  const emails = outbound.filter((m) => m.channel === "email");
  const sms = outbound.filter((m) => m.channel === "sms");

  const openBalanceCents = bills.reduce((s, b) => s + (b.status === "draft" ? 0 : Math.max(0, b.sums.balanceCents)), 0);
  const lifetimeCents = payments.reduce((s, p) => s + p.amountCents - p.refundedCents, 0);
  const unpaid = bills.filter((b) => b.status !== "draft" && b.status !== "void" && b.sums.balanceCents > 0).length;

  return {
    deals,
    jobs,
    quotes,
    invoices: bills,
    payments,
    tasks,
    files,
    appointments,
    emails,
    sms,
    money: { openBalanceCents, lifetimeCents, unpaid },
    counts: {
      deals: deals.length,
      work: jobs.length + quotes.length,
      appointments: appointments.length,
      invoices: invoices.length,
      payments: payments.length,
      tasksOpen: tasks.filter((t) => !t.doneAt).length,
      files: files.length,
      emails: emails.length,
      texts: sms.length,
    },
  };
}
export type ContactTabsData = Awaited<ReturnType<typeof contactTabs>>;
