// The DripJobs messages added 2026-12-15: re-scheduled appointments, job dates, change request replies, updated proposals, financing.

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMockEmailClient, setEmailClient } from "@/lib/integrations/email";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import { createAppointment, notSent, tellCustomer, updateAppointment } from "@/lib/services/appointments";
import { setAutoOn, saveAutoTiming } from "@/lib/services/auto-settings";
import { handleFinancingEmail } from "@/lib/services/financing";
import { composeMessage, sendMessage } from "@/lib/services/outbound";
import { createQuote, markQuoteSent, requestQuoteChanges, saveQuoteItem, waitingChangeRequests } from "@/lib/services/quotes";
import { createRemodelJob } from "@/lib/services/remodel-jobs";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterEach(() => {
  setQuoClient(null);
  setEmailClient(null);
});
afterAll(() => db.$disconnect());

async function sending() {
  const quo = createMockQuoClient();
  setQuoClient(quo);
  const mail = createMockEmailClient();
  mail.sent.length = 0;
  setEmailClient(mail);
  await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "+15135550100", emailFrom: "office@bulldog.test", testPhones: ["+15135550141"], testEmails: ["dana@example.test"] } });
  return { quo, mail };
}

async function sentQuote(owner: Awaited<ReturnType<typeof makeUser>>) {
  const customer = await db.customer.create({ data: { name: "Dana Sample", email: "dana@example.test", phone: "+15135550141" } });
  const q = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Kitchen" });
  await saveQuoteItem(owner, q.id, null, { name: "Cabinets", description: "", qty: 1, unit: "ea", unitCents: 100_000, taxable: false, optional: false, textOnly: false, packageId: null });
  await markQuoteSent(owner, q.id);
  return { q, customer };
}

describe("appointments", () => {
  it("a moved one sends the re-scheduled wording, only when asked; a failure says the save went through", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const { mail, quo } = await sending();
    const when = { color: "mint", userId: "", date: "2031-05-06", start: "13:00", end: "14:00", street: "4 Test Ave", unit: "", city: "Mason", state: "OH", zip: "45040", details: "" };
    const r = await createAppointment(owner, "bulldog", { type: "Site Visit", businessId: "", customerId: "", firstName: "Dana", lastName: "Sample", email: "dana@example.test", phone: "5135550141", source: "", dealName: "", ownerId: "", ...when, sendEmail: false, sendSms: false, smsBody: "" });
    if (!("kind" in r)) throw new Error("expected a save");
    const u = await updateAppointment(owner, r.id, { type: "Site Visit", ...when, date: "2031-05-07" });
    expect(u.moved).toBe(true);
    expect(await tellCustomer(owner, { appointmentId: r.id }, { email: false, sms: false, moved: true })).toEqual([]);
    expect(mail.sent).toHaveLength(0);
    const sent = await tellCustomer(owner, { appointmentId: r.id }, { email: true, sms: true, moved: true });
    expect(notSent(sent)).toBeNull();
    expect(mail.sent[0]!.text).toContain("We've re-scheduled your Site Visit for 1:00 PM on Wednesday, May 7 at 4 Test Ave, Mason, OH 45040");
    expect(quo.sent[0]!.content).toContain("re-scheduled");
    expect((await updateAppointment(owner, r.id, { type: "Site Visit", ...when, date: "2031-05-07", details: "Gate code" })).moved).toBe(false);

    await db.company.update({ where: { id: "bulldog" }, data: { testEmails: [] } });
    expect(notSent(await tellCustomer(owner, { appointmentId: r.id }, { email: true, sms: false, moved: true }))).toMatch(/^The appointment is saved\. Email not sent: .*test mode/);
    const other = await makeUser("office", "degree@x.test", ["degree"]);
    await expect(tellCustomer(other, { appointmentId: r.id }, { email: true, sms: false, moved: true })).rejects.toThrow(/not found/);
  });
});

describe("job dates", () => {
  it("need a start date, then go out with it", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const { mail } = await sending();
    const input = { title: "Deck", customerName: "Dana Sample", customerPhone: "5135550141", customerEmail: "dana@example.test", street: "9 Pine", city: "Mason", state: "OH", zip: "", status: "scheduled" as const, contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" };
    const job = await createRemodelJob(owner, "bulldog", input);
    await expect(composeMessage(owner, "job_scheduled", job.id, "email")).rejects.toThrow(/start date/);
    await db.job.update({ where: { id: job.id }, data: { startDate: "2031-05-07" } });
    const c = await composeMessage(owner, "job_scheduled", job.id, "email");
    expect(c.to).toBe("dana@example.test");
    expect(c.body).toContain("tentatively scheduled for Wednesday, May 7");
    await sendMessage(owner, "job_scheduled", job.id, { channel: "email", to: c.to, subject: c.subject, body: c.body });
    expect(mail.sent).toHaveLength(1);
    expect((await composeMessage(owner, "job_rescheduled", job.id, "sms")).body).toContain("re-scheduled for Wednesday, May 7");
    const other = await makeUser("office", "degree@x.test", ["degree"]);
    await expect(composeMessage(other, "job_scheduled", job.id, "sms")).rejects.toThrow(/not found/);
  });
});

describe("proposal changes", () => {
  it("replies only when switched on, with their comment; the updated proposal clears the request", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const { mail, quo } = await sending();
    const { q } = await sentQuote(owner);
    await requestQuoteChanges(q.token, "Darker cabinets please");
    expect(mail.sent).toHaveLength(0);
    await setAutoOn(owner, "bulldog", "change_request_replies", true);
    await requestQuoteChanges(q.token, "And a bigger sink");
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.text).toContain('"And a bigger sink"');
    expect(mail.sent[0]!.text).toContain(`/q/${q.token}`);
    expect(quo.sent).toHaveLength(0); // text is off until ticked
    await saveAutoTiming(owner, "bulldog", "change_request_replies", { email: false, sms: true });
    await requestQuoteChanges(q.token, "One more thing");
    expect(quo.sent).toHaveLength(1);

    expect(await waitingChangeRequests(owner, q.id)).toHaveLength(3);
    const c = await composeMessage(owner, "quote_updated", q.id, "email");
    expect(c.body).toContain("We have updated the proposal");
    await sendMessage(owner, "quote_updated", q.id, { channel: "email", to: c.to, subject: c.subject, body: c.body });
    expect(await waitingChangeRequests(owner, q.id)).toHaveLength(0);
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status).toBe("sent");
  });
});

describe("financing", () => {
  const news = (status: "offers" | "approved" | "funded") => handleFinancingEmail({ subject: status, text: status }, async () => ({ isFinancingUpdate: true, status, customerName: "Dana Sample", customerEmail: "dana@example.test", amountDollars: null, summary: status }));
  it("offers and approval each go once, worded for whether the proposal is approved, and only when on", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const { mail } = await sending();
    const { q, customer } = await sentQuote(owner);
    await db.activity.create({ data: { type: "financing_opened", customerId: customer.id, quoteId: q.id, jobId: q.jobId } });
    await news("offers");
    expect(mail.sent).toHaveLength(0);
    await setAutoOn(owner, "bulldog", "financing_updates", true);
    await news("offers");
    await news("offers");
    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]!.text).toContain("prequalified offers");
    await news("approved");
    await news("funded");
    expect(mail.sent).toHaveLength(2);
    expect(mail.sent[1]!.text).toContain("To accept your proposal");
    await db.autoMessageLog.deleteMany();
    await db.quote.update({ where: { id: q.id }, data: { status: "accepted" } });
    await news("approved");
    expect(mail.sent[2]!.text).not.toContain("To accept your proposal");
  });
});
