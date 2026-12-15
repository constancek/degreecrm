// Phase 6 part 2: Bulldog appointment / job / invoice reminders and review requests, each with a company switch and timing.

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { AUTO_DEFAULTS, autoConfig, autoOn } from "@/lib/auto-messages";
import { createMockEmailClient, setEmailClient } from "@/lib/integrations/email";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import { createAppointment, updateAppointment, type AppointmentFormInput } from "@/lib/services/appointments";
import { autoSettings, saveAutoTiming, setAutoOn } from "@/lib/services/auto-settings";
import { setOptOuts } from "@/lib/services/drips";
import { runReminders } from "@/lib/services/reminders";
import { createRemodelJob, setRemodelStatus } from "@/lib/services/remodel-jobs";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterEach(() => {
  setQuoClient(null);
  setEmailClient(null);
});
afterAll(() => db.$disconnect());

const form = (over: Partial<AppointmentFormInput> = {}): AppointmentFormInput => ({
  type: "Site Visit", businessId: "", customerId: "", firstName: "Dana", lastName: "Sample", email: "dana@example.test", phone: "(513) 555-0141",
  source: "", dealName: "", ownerId: "", color: "mint", userId: "", date: "2031-05-06", start: "13:00", end: "14:00",
  street: "4 Test Ave", unit: "", city: "Mason", state: "OH", zip: "45040", details: "", sendEmail: false, sendSms: false, smsBody: "", ...over,
});
const jobInput = (over: object = {}) => ({ title: "Deck", customerName: "Dana Sample", customerPhone: "5135550141", customerEmail: "dana@example.test", street: "9 Pine", city: "Mason", state: "OH", zip: "", status: "scheduled" as const, contractCents: 0, materialsBudgetCents: 0, startDate: "2031-05-07", endDate: "", notes: "", ...over });

async function sending() {
  const quo = createMockQuoClient();
  setQuoClient(quo);
  const mail = createMockEmailClient();
  mail.sent.length = 0;
  setEmailClient(mail);
  await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "+15135550100", emailFrom: "office@bulldog.test", testPhones: ["+15135550141"], testEmails: ["dana@example.test"] } });
  return { quo, mail };
}

describe("settings", () => {
  it("everything but drips starts off; the owner switches kinds and sets their timing", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    const s = await autoSettings(owner, "bulldog");
    expect(s.kinds.map((k) => [k.key, k.on])).toEqual([["drips", true], ["appointment_reminders", false], ["job_reminders", false], ["invoice_reminders", false], ["review_requests", false], ["change_request_replies", false], ["financing_updates", false]]);
    expect(s.config).toEqual(AUTO_DEFAULTS);
    await setAutoOn(owner, "bulldog", "appointment_reminders", true);
    await saveAutoTiming(owner, "bulldog", "appointment_reminders", { hoursBefore: 2, email: true, sms: false });
    const c = await db.company.findUniqueOrThrow({ where: { id: "bulldog" } });
    expect(autoOn(c, "appointment_reminders")).toBe(true);
    expect(autoConfig(c.autoConfig).appointment_reminders).toEqual({ on: true, hoursBefore: 2, email: true, sms: false });
    await expect(saveAutoTiming(owner, "bulldog", "appointment_reminders", { hoursBefore: 500 })).rejects.toThrow(/1 to 168/);
    await expect(saveAutoTiming(owner, "bulldog", "invoice_reminders", { email: false, sms: false })).rejects.toThrow(/email, text or both/);
    await expect(setAutoOn(office, "bulldog", "job_reminders", true)).rejects.toThrow(/owner/);
    expect(autoConfig({ job_reminders: { sendHour: 3 } }).job_reminders.sendHour).toBe(17); // out of range → default
  });
});

describe("appointment reminders", () => {
  it("go once, hoursBefore the start, in texting hours; a new time gets a new one; opt-outs are honoured", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const { quo, mail } = await sending();
    const r = await createAppointment(owner, "bulldog", form());
    if (!("kind" in r)) throw new Error("expected a save");

    // Off: nothing.
    expect(await runReminders(new Date("2031-05-05T18:00:00Z"))).toBe(0);
    await setAutoOn(owner, "bulldog", "appointment_reminders", true);
    // Too early (2 days before): nothing.
    expect(await runReminders(new Date("2031-05-04T18:00:00Z"))).toBe(0);
    // Monday 2 pm Eastern, 23 hours before.
    expect(await runReminders(new Date("2031-05-05T18:00:00Z"))).toBe(1);
    expect(quo.sent).toEqual([{ to: "+15135550141", content: expect.stringMatching(/^Hi, Dana! A reminder of your Site Visit with Bulldog Remodel Group on Tuesday, May 6 at 1:00 PM, at 4 Test Ave, Mason, OH 45040\..* Reply STOP to opt out\.$/) }]);
    expect(mail.sent.at(-1)).toMatchObject({ to: "dana@example.test", subject: "Reminder: your Site Visit on Tuesday, May 6" });
    expect(mail.sent.at(-1)!.html).toContain("/u/");
    expect(await runReminders(new Date("2031-05-05T19:00:00Z"))).toBe(0); // never twice
    const logged = await db.outboundMessage.findMany({ where: { kind: "reminder", recordId: r.id } });
    expect(logged.map((m) => m.channel).sort()).toEqual(["email", "sms"]);

    // Moved to Wednesday: a new reminder.
    await updateAppointment(owner, r.id, { ...form(), date: "2031-05-07" } as never, { force: true });
    expect(await runReminders(new Date("2031-05-06T18:00:00Z"))).toBe(1);

    // Opted out of reminders: logged as skipped.
    await setOptOuts(owner, (await db.appointment.findUniqueOrThrow({ where: { id: r.id } })).customerId, { remindersOff: true });
    await updateAppointment(owner, r.id, { ...form(), date: "2031-05-08" } as never, { force: true });
    expect(await runReminders(new Date("2031-05-07T18:00:00Z"))).toBe(0);
    expect(await db.autoMessageLog.findFirst({ where: { recordId: `appointment:${r.id}`, status: "skipped" } })).toMatchObject({ note: expect.stringMatching(/opted out of reminders/) });
  });

  it("nothing goes out on Sunday or at night", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    await sending();
    await createAppointment(owner, "bulldog", form({ date: "2031-05-05" })); // Monday 1 pm
    await setAutoOn(owner, "bulldog", "appointment_reminders", true);
    expect(await runReminders(new Date("2031-05-04T18:00:00Z"))).toBe(0); // Sunday
    expect(await runReminders(new Date("2031-05-05T03:00:00Z"))).toBe(0); // 11 pm
    expect(await runReminders(new Date("2031-05-05T13:30:00Z"))).toBe(1); // Monday 9:30 am
  });
});

describe("job reminders", () => {
  it("go daysBefore the start date, from the hour set", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const { mail } = await sending();
    const job = await createRemodelJob(owner, "bulldog", jobInput());
    await setAutoOn(owner, "bulldog", "job_reminders", true);
    await saveAutoTiming(owner, "bulldog", "job_reminders", { daysBefore: 1, sendHour: 17, email: true, sms: false });
    expect(await runReminders(new Date("2031-05-06T20:00:00Z"))).toBe(0); // 4 pm
    expect(await runReminders(new Date("2031-05-06T21:30:00Z"))).toBe(1); // 5:30 pm
    expect(mail.sent.at(-1)).toMatchObject({ subject: "Your project starts Wednesday, May 7" });
    expect(await db.activity.count({ where: { jobId: job.id, type: "auto_message" } })).toBe(1);
    expect(await runReminders(new Date("2031-05-06T22:00:00Z"))).toBe(0);
  });
});

describe("invoice reminders", () => {
  it("go after the due date while there is a balance, then every few days, up to the limit", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const { mail } = await sending();
    const job = await createRemodelJob(owner, "bulldog", jobInput({ status: "in_progress" }));
    const inv = await db.invoice.create({ data: { companyId: "bulldog", jobId: job.id, number: "BRG-I-9001", token: "tok-inv-reminder-0000000001", status: "sent", issuedOn: "2031-04-01", dueOn: "2031-05-01", sentAt: new Date("2031-04-01T12:00:00Z"), items: { create: [{ sortOrder: 0, description: "Deck", unitCents: 500_000 }] } } });
    await setAutoOn(owner, "bulldog", "invoice_reminders", true);
    await saveAutoTiming(owner, "bulldog", "invoice_reminders", { daysAfterDue: 3, repeatDays: 7, maxReminders: 2 });
    expect(await runReminders(new Date("2031-05-03T15:00:00Z"))).toBe(0); // 2 days late
    expect(await runReminders(new Date("2031-05-05T15:00:00Z"))).toBe(1); // 4 days late
    expect(mail.sent.at(-1)!.subject).toBe("Reminder: invoice BRG-I-9001 from Bulldog Remodel Group");
    expect(mail.sent.at(-1)!.text).toContain("$5,000.00");
    expect(mail.sent.at(-1)!.text).toContain("/i/tok-inv-reminder-0000000001");
    expect(await runReminders(new Date("2031-05-08T15:00:00Z"))).toBe(0); // too soon for the next
    expect(await runReminders(new Date("2031-05-12T15:00:00Z"))).toBe(1); // 3 + 7 days
    expect(await runReminders(new Date("2031-05-30T15:00:00Z"))).toBe(0); // limit of 2
    expect((await db.invoice.findUniqueOrThrow({ where: { id: inv.id } })).remindedAt).toEqual(new Date("2031-05-12T15:00:00Z"));

    // Paid: no more.
    const other = await db.invoice.create({ data: { companyId: "bulldog", jobId: job.id, number: "BRG-I-9002", token: "tok-inv-reminder-0000000002", status: "sent", issuedOn: "2031-04-01", dueOn: "2031-05-01", items: { create: [{ sortOrder: 0, description: "Rails", unitCents: 10_000 }] } } });
    await db.invoicePayment.create({ data: { invoiceId: other.id, amountCents: 10_000, paidOn: "2031-05-02", method: "check" } as never });
    expect(await runReminders(new Date("2031-05-06T15:00:00Z"))).toBe(0);
  });
});

describe("review requests", () => {
  it("go once after a job is completed, with the review link; not without one", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const { quo, mail } = await sending();
    const job = await createRemodelJob(owner, "bulldog", jobInput({ status: "in_progress" }));
    await setRemodelStatus(owner, job.id, "completed");
    await db.job.update({ where: { id: job.id }, data: { completedAt: new Date("2031-05-04T15:00:00Z") } });
    await setAutoOn(owner, "bulldog", "review_requests", true);
    expect(await runReminders(new Date("2031-05-06T15:00:00Z"))).toBe(0); // no review link
    await db.company.update({ where: { id: "bulldog" }, data: { reviewUrl: "https://g.page/r/example-review" } });
    expect(await runReminders(new Date("2031-05-06T15:00:00Z"))).toBe(1);
    expect(mail.sent.at(-1)!.html).toContain('href="https://g.page/r/example-review"');
    expect(mail.sent.at(-1)!.html).toContain("Leave a review");
    expect(quo.sent.at(-1)!.content).toContain("https://g.page/r/example-review");
    expect(await runReminders(new Date("2031-05-07T15:00:00Z"))).toBe(0);
  });
});
