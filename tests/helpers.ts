import { db } from "@/lib/db";
import type { StaffActor } from "@/lib/session";

export async function resetDb() {
  await db.$executeRawUnsafe(
    `TRUNCATE "MessageTemplate", "OutboundMessage", "NotifyPref", "CompanyDocument", "Photo", "AutomationRun", "Automation", "Pipeline", "CompanyCalendar", "PipelineStage", "EstimateTemplate", "Discount", "RecurringVisit", "RecurringWork", "CustomField", "LeadSourceName", "TimeEntry", "CalendarEvent", "CustomerPortal", "Task", "JobLabel", "JobFile", "JobEvent", "ChangeOrder", "Quote", "QuoteTemplate", "QuoteSectionTemplate", "CatalogItem", "PlanTemplate", "CustomerPlan", "CustomerContact", "Equipment", "Invoice", "InvoicePayment", "Worker", "WorkEntry", "CrewPayment", "JobExpense", "JobTask", "ChecklistTemplate", "BookingRequest", "Message", "Enrollment", "Payment", "Signature", "Visit", "Deal", "Job", "LineItem", "ProposalOption", "Proposal", "LeadPhoto", "Setting", "Activity", "OutboxEvent", "OAuthToken", "OAuthCode", "OAuthClient", "Lead", "Property", "Customer", "User", "Counter" CASCADE`,
  );
  await db.company.updateMany({ data: { goalCollectedCents: null, goalSoldCents: null, hiddenStages: [], docStyle: {}, proposalPage: {}, socials: {}, website: "", reviewUrl: "", heroPath: null, aboutPhotoPath: null, testEmails: [], testPhones: [], emailFrom: "", replyEmail: "", bccOnReceipt: "", notifyOff: [] } });
  await db.company.updateMany({ where: { kind: "remodel" }, data: { costingIncludesTax: true, sendMode: "test" } });
  await db.company.updateMany({ where: { kind: "service" }, data: { costingIncludesTax: false, sendMode: "live" } });
}

export async function makeUser(role: "owner" | "tech" | "office", email: string, companyIds?: string[]): Promise<StaffActor> {
  const u = await db.user.create({ data: { name: email.split("@")[0]!, email, role, ...(companyIds ? { companyIds } : {}) } });
  return { kind: "user", id: u.id, role: u.role, name: u.name, email: u.email, companyIds: u.companyIds, via: "web" };
}
