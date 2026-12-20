import { db } from "@/lib/db";
import type { StaffActor } from "@/lib/session";

/** Work a previous test left running can deadlock the big TRUNCATE; Postgres then aborts it, so try again. */
async function truncateAll(sql: string) {
  for (let attempt = 1; ; attempt++) {
    try {
      await db.$executeRawUnsafe(sql);
      return;
    } catch (e) {
      if (attempt >= 5 || !String(e).includes("40P01")) throw e;
      await new Promise((r) => setTimeout(r, 200 * attempt));
    }
  }
}

export async function resetDb() {
  await truncateAll(
    `TRUNCATE "BooksSync", "AppointmentRequest", "BookingForm", "PaymentCheckout", "MessageTemplate", "OutboundMessage", "NotifyPref", "CompanyDocument", "Photo", "AutomationRun", "Automation", "Pipeline", "CompanyCalendar", "PipelineStage", "EstimateTemplate", "Discount", "RecurringVisit", "RecurringWork", "CustomField", "LeadSourceName", "TimeEntry", "CalendarEvent", "CustomerPortal", "Task", "JobLabel", "JobFile", "JobEvent", "ChangeOrder", "Quote", "QuoteTemplate", "QuoteSectionTemplate", "CatalogItem", "PlanTemplate", "CustomerPlan", "CustomerContact", "CustomerChannel", "Business", "Appointment", "AutoMessageLog", "ChatRead", "Crew", "RecurringJob", "BlastRecipient", "Blast", "DripSend", "DripEnrollment", "DripStep", "DripSequence", "Equipment", "Invoice", "InvoicePayment", "Worker", "WorkEntry", "CrewPayment", "JobExpense", "JobTask", "ChecklistTemplate", "BookingRequest", "Message", "Enrollment", "Payment", "Signature", "Visit", "Deal", "Job", "LineItem", "ProposalOption", "Proposal", "LeadPhoto", "Setting", "Activity", "OutboxEvent", "OAuthToken", "OAuthCode", "OAuthClient", "Lead", "Property", "Customer", "User", "Counter" CASCADE`,
  );
  await db.company.updateMany({ data: { goalCollectedCents: null, goalSoldCents: null, laborBurdenBps: 0, hiddenStages: [], docStyle: {}, proposalPage: {}, socials: {}, website: "", reviewUrl: "", heroPath: null, aboutPhotoPath: null, testEmails: [], testPhones: [], emailFrom: "", replyEmail: "", bccOnReceipt: "", notifyOff: [], autoOff: [], autoConfig: {}, appSettings: {}, payments: {}, costsFromBooks: false } });
  await db.company.updateMany({ where: { kind: "remodel" }, data: { costingIncludesTax: true, sendMode: "test", textFrom: "" } });
  await db.company.updateMany({ where: { kind: "service" }, data: { costingIncludesTax: false, sendMode: "live" } });
}

export async function makeUser(role: "owner" | "tech" | "office", email: string, companyIds?: string[]): Promise<StaffActor> {
  const u = await db.user.create({ data: { name: email.split("@")[0]!, email, role, ...(companyIds ? { companyIds } : {}) } });
  return { kind: "user", id: u.id, role: u.role, name: u.name, email: u.email, companyIds: u.companyIds, via: "web" };
}
