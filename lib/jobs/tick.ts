import { db } from "@/lib/db";
import { PRE_SALE_STAGES } from "@/lib/stages";
import { SYSTEM } from "@/lib/services/actor";
import { changeStage } from "@/lib/services/leads";
import { processOutbox } from "@/lib/services/outbox";
import { sendDueMessages } from "@/lib/services/outbound";
import { ensureDefaultSequences, processDueEnrollments } from "@/lib/services/sequences";
import { pollCalendars, syncPendingVisits } from "@/lib/services/visits";
import { syncPendingBulldog } from "@/lib/services/bulldog-gcal";
import { pollInvoices, requestReviews } from "@/lib/services/jobs";
import { refreshTokens } from "@/lib/services/quickbooks-auth";
import { pollDepositInvoices, pollServiceFeeInvoices } from "@/lib/services/payments";
import { closePlanVisits } from "@/lib/services/plans";
import { tickRecurringWork } from "@/lib/services/recurring-work";
import { retrySignedCopies } from "@/lib/services/signing";
import { syncStatusRecipients } from "@/lib/services/status-sync";
import { runDueAutomations } from "@/lib/services/automations";
import { runDueDrips } from "@/lib/services/drips";
import { runReminders } from "@/lib/services/reminders";
import { runRecurringJobs } from "@/lib/services/recurring-jobs";
import { runBlasts } from "@/lib/services/blasts";
import { syncBooks } from "@/lib/services/books-sync";

const HOUR = 3_600_000;
const automation = SYSTEM("Automation");

/** Hours a new request can sit before it moves to "Needs scheduling" (and the booking texts start). */
export const NEEDS_SCHEDULING_AFTER_HOURS = 4;

/**
 * `new` → `follow_up` ("Needs scheduling") when nothing is booked within 4 hours. Requests where the customer
 * already picked arrival windows stay in New request until the owner confirms or declines them.
 */
async function autoFollowUp(now: Date) {
  const due = await db.lead.findMany({
    where: {
      stage: "new",
      stageChangedAt: { lte: new Date(now.getTime() - NEEDS_SCHEDULING_AFTER_HOURS * HOUR) },
      visits: { none: { kind: "estimate", status: { not: "cancelled" } } },
      bookings: { none: { status: "pending" } },
    },
    select: { id: true },
    take: 100,
  });
  for (const { id } of due) await changeStage(automation, id, "follow_up");
  return due.length;
}

/** Pre-sale leads with no activity for 60 days → `lost`. */
async function autoLost(now: Date) {
  const due = await db.lead.findMany({
    where: { stage: { in: PRE_SALE_STAGES }, lastActivityAt: { lte: new Date(now.getTime() - 60 * 24 * HOUR) } },
    select: { id: true },
    take: 100,
  });
  for (const { id } of due) await changeStage(automation, id, "lost", { lostReason: "No activity for 60 days" });
  return due.length;
}

/** Intuit refresh tokens expire after ~100 days unused; refresh once a day. */
async function keepQuickBooksAlive(now: Date) {
  if (now.getUTCHours() !== 9 || now.getUTCMinutes() !== 0) return false;
  await refreshTokens({ force: true });
  return true;
}

async function step<T>(name: string, fn: () => Promise<T>): Promise<T | string> {
  try {
    return await fn();
  } catch (err) {
    console.error(`[tick:${name}]`, err);
    return `error: ${err instanceof Error ? err.message : String(err)}`;
  }
}

/** One scheduler pass. Safe to run concurrently and as often as every minute. Steps fail independently. */
export async function runTick(now = new Date()) {
  await step("sequences-init", ensureDefaultSequences);
  return {
    followUp: await step("followUp", () => autoFollowUp(now)),
    lost: await step("lost", () => autoLost(now)),
    texts: await step("texts", () => processDueEnrollments(now)),
    calendarPush: await step("calendarPush", () => syncPendingVisits()),
    bulldogCalendarPush: await step("bulldogCalendarPush", () => syncPendingBulldog()),
    calendarPoll: await step("calendarPoll", () => pollCalendars(now)),
    invoices: await step("invoices", () => (now.getUTCMinutes() % 10 === 0 ? pollInvoices() : Promise.resolve(0))),
    serviceFees: await step("serviceFees", () => (now.getUTCMinutes() % 10 === 5 ? pollServiceFeeInvoices() : Promise.resolve(0))),
    depositInvoices: await step("depositInvoices", () => (now.getUTCMinutes() % 10 === 2 ? pollDepositInvoices() : Promise.resolve(0))),
    reviews: await step("reviews", () => requestReviews(now)),
    planVisits: await step("planVisits", () => closePlanVisits()),
    recurringWork: await step("recurringWork", () => (now.getUTCMinutes() % 10 === 7 ? tickRecurringWork() : Promise.resolve(0))),
    recurringJobs: await step("recurringJobs", () => (now.getUTCMinutes() % 10 === 8 ? runRecurringJobs(now) : Promise.resolve(0))),
    signedCopies: await step("signedCopies", () => retrySignedCopies()),
    quickbooks: await step("quickbooks", () => keepQuickBooksAlive(now)),
    statusRecipients: await step("statusRecipients", () => (now.getUTCMinutes() === 13 ? syncStatusRecipients() : Promise.resolve(0))),
    outbox: await step("outbox", () => processOutbox(50)),
    automations: await step("automations", () => runDueAutomations(now)),
    drips: await step("drips", () => runDueDrips(now)),
    reminders: await step("reminders", () => (now.getUTCMinutes() % 5 === 3 ? runReminders(now) : Promise.resolve(0))),
    blasts: await step("blasts", () => runBlasts(now)),
    scheduledMessages: await step("scheduledMessages", () => sendDueMessages(now)),
    books: await step("books", () => (now.getUTCMinutes() % 10 === 4 ? syncBooks(now) : Promise.resolve(0))),
  };
}
