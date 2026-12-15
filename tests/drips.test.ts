// Phase 6 part 1: Bulldog drips (sequences per stage, steps with waits, start/stop on stage changes, sending through
// test mode, opt-outs, the company switch, open tracking), the unsubscribe link and the contact Status filter.

import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMockEmailClient, setEmailClient } from "@/lib/integrations/email";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import { optOutReason, splitWait, waitText } from "@/lib/auto-messages";
import { autoSettings, setAutoOn } from "@/lib/services/auto-settings";
import { listCustomers } from "@/lib/services/customers";
import { createDeal, moveDeal } from "@/lib/services/deals";
import * as D from "@/lib/services/drips";
import { createRemodelJob, setRemodelStatus } from "@/lib/services/remodel-jobs";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterEach(() => {
  setQuoClient(null);
  setEmailClient(null);
});
afterAll(() => db.$disconnect());

const TUESDAY_11AM = new Date("2031-05-06T15:00:00Z");
const SUNDAY_11AM = new Date("2031-05-04T15:00:00Z");

const dealInput = (extra: object = {}) => ({
  title: "Roof repair", customerName: "Dana Sample", customerPhone: "(513) 555-0141", customerEmail: "dana@example.test", street: "4 Test Ave", city: "Mason", state: "OH", zip: "45040",
  source: "Website", stage: "cold" as const, valueCents: 900_000, notes: "", ...extra,
});
const step = (extra: Partial<D.StepInput> = {}): D.StepInput => ({ name: "Hello", method: "both", immediate: true, subject: "Hi {first-name}", body: "Thanks for asking about {deal-name}.\n{view-proposals-button}", smsBody: "Hi {first-name}, {company-name} here.", ...extra });

async function sendingSetup() {
  const quo = createMockQuoClient();
  setQuoClient(quo);
  const mail = createMockEmailClient();
  mail.sent.length = 0;
  setEmailClient(mail);
  await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "+15135550100", emailFrom: "office@bulldog.test", testPhones: ["+15135550141"], testEmails: ["dana@example.test"] } });
  return { quo, mail };
}

async function coldSequence(owner: Awaited<ReturnType<typeof makeUser>>) {
  const seq = await D.saveSequence(owner, "bulldog", null, { board: "deal", stageKey: "cold", name: "Aggressive New Lead Follow Up" });
  await D.saveStep(owner, "bulldog", seq.id, null, step());
  await D.saveStep(owner, "bulldog", seq.id, null, step({ name: "2 Day", method: "email", immediate: false, waitAmount: 2, waitUnit: "days" }));
  return seq;
}

describe("pure helpers", () => {
  it("shows waits as DripJobs does and splits them for the editor", () => {
    expect(waitText(0)).toBe("immediately");
    expect(waitText(30)).toBe("30 Minutes");
    expect(waitText(2880)).toBe("2 Days");
    expect(waitText(60)).toBe("1 Hour");
    expect(splitWait(4320)).toEqual({ amount: 3, unit: "days" });
    expect(splitWait(90)).toEqual({ amount: 90, unit: "minutes" });
  });
  it("knows which opt-out stops which message", () => {
    const none = { smsOptOut: false, dripsOff: false, blastsOff: false, remindersOff: false, emailOptOut: false, emailSuppressed: false };
    expect(optOutReason(none, "email", "drip")).toBeNull();
    expect(optOutReason({ ...none, dripsOff: true }, "sms", "drip")).toMatch(/drips/);
    expect(optOutReason({ ...none, dripsOff: true }, "sms", "reminder")).toBeNull();
    expect(optOutReason({ ...none, emailSuppressed: true }, "email", "blast")).toMatch(/suppressed/);
    expect(optOutReason({ ...none, smsOptOut: true }, "email", "drip")).toBeNull();
  });
});

describe("setting up", () => {
  it("the first sequence of a stage is the default; the owner can move the default", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const a = await D.saveSequence(owner, "bulldog", null, { board: "deal", stageKey: "warm", name: "A" });
    const b = await D.saveSequence(owner, "bulldog", null, { board: "deal", stageKey: "warm", name: "B" });
    expect([a.isDefault, b.isDefault]).toEqual([true, false]);
    await D.setDefaultSequence(owner, "bulldog", b.id);
    const o = await D.dripOverview(owner, "bulldog", "deal");
    const warm = o.stages.find((s) => s.key === "warm")!;
    expect(warm.sequences.map((s) => [s.name, s.isDefault])).toEqual([["B", true], ["A", false]]);
    expect(o.stages.map((s) => s.label)).toContain("Cold Leads");
    expect(o.stages.some((s) => s.key === "won")).toBe(false);
    await D.deleteSequence(owner, "bulldog", b.id);
    expect((await db.dripSequence.findUniqueOrThrow({ where: { id: a.id } })).isDefault).toBe(true);
  });

  it("checks the drip form and keeps drips owner-only and Bulldog-only", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    const seq = await D.saveSequence(owner, "bulldog", null, { board: "deal", stageKey: "cold", name: "S" });
    await expect(D.saveStep(owner, "bulldog", seq.id, null, step({ immediate: false, waitAmount: 0 }))).rejects.toThrow(/Send immediately/);
    await expect(D.saveStep(owner, "bulldog", seq.id, null, step({ method: "email", subject: "" }))).rejects.toThrow(/subject/);
    await expect(D.saveStep(owner, "bulldog", seq.id, null, step({ method: "sms", smsBody: "" }))).rejects.toThrow(/text message/);
    const s = await D.saveStep(owner, "bulldog", seq.id, null, step({ immediate: false, waitAmount: 3, waitUnit: "hours", method: "sms" }));
    expect(s).toMatchObject({ waitMinutes: 180, method: "sms", subject: "", body: "" });
    await expect(D.saveSequence(office, "bulldog", null, { board: "deal", stageKey: "cold", name: "X" })).rejects.toThrow(/owner/);
    await expect(D.saveSequence(owner, "degree", null, { board: "deal", stageKey: "cold", name: "X" })).rejects.toThrow(/Bulldog/);
    await expect(D.saveSequence(owner, "bulldog", null, { board: "job", stageKey: "cold", name: "X" })).rejects.toThrow(/stage/);
  });
});

describe("starting and stopping", () => {
  it("a new deal starts the stage's default; moving on stops it and starts the next stage's", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const seq = await coldSequence(owner);
    const warm = await D.saveSequence(owner, "bulldog", null, { board: "deal", stageKey: "warm", name: "Warm" });
    await D.saveStep(owner, "bulldog", warm.id, null, step({ name: "Warm hello" }));
    const before = Date.now();
    const deal = await createDeal(owner, "bulldog", dealInput());
    const e = await db.dripEnrollment.findFirstOrThrow({ where: { dealId: deal.id }, include: { sends: { include: { step: true } } } });
    expect(e).toMatchObject({ sequenceId: seq.id, status: "active", stageKey: "cold" });
    const twoDay = e.sends.find((x) => x.step.name === "2 Day")!;
    expect(twoDay.dueAt.getTime() - e.startedAt.getTime()).toBe(2 * 86_400_000);
    expect(e.startedAt.getTime()).toBeGreaterThanOrEqual(before - 1000);

    await moveDeal(owner, deal.id, "warm");
    const all = await db.dripEnrollment.findMany({ where: { dealId: deal.id }, orderBy: { startedAt: "asc" }, include: { sends: true } });
    expect(all.map((x) => [x.stageKey, x.status])).toEqual([["cold", "stopped"], ["warm", "active"]]);
    expect(all[0]!.stoppedReason).toBe("Left the stage");
    expect(all[0]!.sends.every((x) => x.status === "skipped")).toBe(true);

    // No sequence for the stage: the old one stops, nothing starts.
    await moveDeal(owner, deal.id, "on_hold");
    expect(await db.dripEnrollment.count({ where: { dealId: deal.id, status: "active" } })).toBe(0);
  });

  it("the office can stop a deal's drip or put it on another sequence of its stage", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    await coldSequence(owner);
    const other = await D.saveSequence(owner, "bulldog", null, { board: "deal", stageKey: "cold", name: "Gentle" });
    await D.saveStep(owner, "bulldog", other.id, null, step({ name: "Gentle one", immediate: false, waitAmount: 1, waitUnit: "days" }));
    const wrong = await D.saveSequence(owner, "bulldog", null, { board: "deal", stageKey: "warm", name: "Warm" });
    const deal = await createDeal(office, "bulldog", dealInput());

    await expect(D.startDrip(office, { dealId: deal.id }, wrong.id)).rejects.toThrow(/stage it's in/);
    const now = new Date();
    await D.startDrip(office, { dealId: deal.id }, other.id, now);
    const panel = await D.cardDrips(office, { dealId: deal.id });
    expect(panel.enrollments.map((x) => [x.sequence.name, x.status])).toEqual([["Gentle", "active"], ["Aggressive New Lead Follow Up", "stopped"]]);
    expect(panel.enrollments[0]!.sends[0]!.dueAt.getTime()).toBe(now.getTime() + 86_400_000);
    expect(panel.options.map((o) => o.name)).toEqual(["Aggressive New Lead Follow Up", "Gentle"]);

    await D.stopDrip(office, { dealId: deal.id });
    expect(await db.dripEnrollment.count({ where: { dealId: deal.id, status: "active" } })).toBe(0);
    await expect(D.stopDrip(office, { dealId: deal.id })).rejects.toThrow(/No drip/);
    expect(await db.activity.count({ where: { dealId: deal.id, type: { in: ["drip_started", "drip_stopped"] } } })).toBe(2);
  });

  it("jobs start drips by status", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const seq = await D.saveSequence(owner, "bulldog", null, { board: "job", stageKey: "scheduled", name: "Proposal Accepted Sequence" });
    await D.saveStep(owner, "bulldog", seq.id, null, step({ method: "email", immediate: false, waitAmount: 30, waitUnit: "minutes" }));
    const job = await createRemodelJob(owner, "bulldog", { title: "Deck", customerName: "Dee Owes", customerPhone: "5135550103", customerEmail: "", street: "9 Pine", city: "Mason", state: "OH", zip: "", status: "scheduled", contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" });
    expect(await db.dripEnrollment.findFirst({ where: { jobId: job.id } })).toMatchObject({ status: "active", stageKey: "scheduled" });
    await setRemodelStatus(owner, job.id, "in_progress");
    expect(await db.dripEnrollment.findFirst({ where: { jobId: job.id } })).toMatchObject({ status: "stopped", stoppedReason: "Left the stage" });
  });
});

describe("sending", () => {
  it("sends due drips through test mode, fills keywords, logs them and tracks opens", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const { quo, mail } = await sendingSetup();
    await coldSequence(owner);
    const deal = await createDeal(owner, "bulldog", dealInput());
    expect(await D.runDueDrips(TUESDAY_11AM)).toBe(2);

    expect(quo.sent).toEqual([{ to: "+15135550141", content: "Hi Dana, Bulldog Remodel Group here. Reply STOP to opt out." }]);
    const emails = mail.sent.filter((m) => m.to === "dana@example.test");
    expect(emails.map((m) => m.subject)).toEqual(["Hi Dana", "Hi Dana"]);
    expect(emails[0]!.text).toContain("Thanks for asking about Roof repair.");
    expect(emails[0]!.text).toMatch(/\/portal\/[\w-]+/); // {view-proposals-button} → the contact's portal link
    expect(emails[0]!.html).toContain(">View proposals</a>");
    expect(emails[0]!.html).toMatch(/\/u\/[\w]+\.bulldog\.[\w-]+/); // unsubscribe
    expect(emails[0]!.html).toMatch(/\/o\/[a-z0-9]+/); // open tracking

    const logs = await db.outboundMessage.findMany({ where: { kind: "drip" }, orderBy: { createdAt: "asc" } });
    expect(logs.map((l) => [l.channel, l.status])).toEqual(expect.arrayContaining([["email", "sent"], ["sms", "sent"]]));
    expect(logs.every((l) => l.customerId === deal.customerId)).toBe(true);
    const enrollment = await db.dripEnrollment.findFirstOrThrow({ where: { dealId: deal.id } });
    expect(enrollment.status).toBe("completed");
    expect(await db.activity.count({ where: { dealId: deal.id, type: "drip_sent" } })).toBe(2);

    const email = logs.find((l) => l.channel === "email")!;
    await D.markOpened(email.id);
    await D.markOpened(email.id);
    const o = await D.dripOverview(owner, "bulldog", "deal");
    const steps = o.stages.find((s) => s.key === "cold")!.sequences[0]!.steps;
    expect(steps.find((s) => s.name === "Hello")).toMatchObject({ sent: 1, opened: 1 });
    expect(steps.find((s) => s.name === "2 Day")).toMatchObject({ sent: 1, opened: 0 });

    // The contact's Emails / SMS tabs see them.
    const { contactTabs } = await import("@/lib/services/contact-tabs");
    const tabs = await contactTabs(owner, "bulldog", deal.customerId, "2031-05-06");
    expect(tabs.counts.emails).toBeGreaterThanOrEqual(2);
    expect(tabs.counts.texts).toBe(1);
  });

  it("test mode refuses other addresses; the drip is skipped with the reason", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const { quo } = await sendingSetup();
    await db.company.update({ where: { id: "bulldog" }, data: { testPhones: [], testEmails: [] } });
    await coldSequence(owner);
    const deal = await createDeal(owner, "bulldog", dealInput());
    await D.runDueDrips(TUESDAY_11AM);
    expect(quo.sent).toEqual([]);
    const sends = await db.dripSend.findMany({ where: { enrollment: { dealId: deal.id } } });
    expect(sends.every((s) => s.status === "skipped" && /test mode/.test(s.note ?? ""))).toBe(true);
    expect(await db.outboundMessage.count({ where: { kind: "drip", status: "failed" } })).toBe(3); // Hello: email + text; 2 Day: email
  });

  it("honours the contact's opt-outs, the company switch, switched-off steps and texting hours", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const { quo, mail } = await sendingSetup();
    const seq = await coldSequence(owner);
    const deal = await createDeal(owner, "bulldog", dealInput());

    // Texts wait for Monday morning.
    await D.runDueDrips(SUNDAY_11AM);
    const hello = await db.dripSend.findFirstOrThrow({ where: { enrollment: { dealId: deal.id }, step: { name: "Hello" } } });
    expect(hello.status).toBe("pending");
    expect(hello.dueAt.toISOString()).toBe("2031-05-05T13:00:00.000Z"); // 9 am Eastern Monday

    // Company switch off: skipped.
    await setAutoOn(owner, "bulldog", "drips", false);
    expect((await autoSettings(owner, "bulldog")).kinds.find((k) => k.key === "drips")!.on).toBe(false);
    await D.runDueDrips(TUESDAY_11AM);
    expect((await db.dripSend.findUniqueOrThrow({ where: { id: hello.id } })).note).toMatch(/switched off/);
    await setAutoOn(owner, "bulldog", "drips", true);

    // Opted out of drips: a new deal's drips are skipped.
    await D.setOptOuts(owner, deal.customerId, { dripsOff: true });
    const second = await createDeal(owner, "bulldog", dealInput({ title: "Gutters" }));
    await D.runDueDrips(TUESDAY_11AM);
    const notes = (await db.dripSend.findMany({ where: { enrollment: { dealId: second.id } } })).map((s) => s.note);
    expect(notes.every((n) => /opted out of drips/.test(n ?? ""))).toBe(true);

    // A switched-off step is skipped; the rest still go.
    await D.setOptOuts(owner, deal.customerId, { dripsOff: false, smsOptOut: true });
    const third = await createDeal(owner, "bulldog", dealInput({ title: "Siding" }));
    const twoDay = await db.dripStep.findFirstOrThrow({ where: { sequenceId: seq.id, name: "2 Day" } });
    await D.setStepActive(owner, "bulldog", twoDay.id, false);
    mail.sent.length = 0;
    await D.runDueDrips(TUESDAY_11AM);
    const sends = await db.dripSend.findMany({ where: { enrollment: { dealId: third.id } }, include: { step: true } });
    expect(sends.find((s) => s.step.name === "2 Day")).toMatchObject({ status: "skipped", note: "Drip turned off" });
    expect(sends.find((s) => s.step.name === "Hello")).toMatchObject({ status: "sent" });
    expect(sends.find((s) => s.step.name === "Hello")!.note).toMatch(/Emailed.*Text not sent: the contact opted out of texts/);
    expect(quo.sent).toEqual([]);
    expect(mail.sent.length).toBe(1);
  });

  it("a deal that moved on before the wait was over gets nothing more", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    await sendingSetup();
    await coldSequence(owner);
    const deal = await createDeal(owner, "bulldog", dealInput());
    // Moved without the hook (e.g. an import): the send notices at send time.
    await db.deal.update({ where: { id: deal.id }, data: { stage: "warm" } });
    await D.runDueDrips(TUESDAY_11AM);
    const e = await db.dripEnrollment.findFirstOrThrow({ where: { dealId: deal.id }, include: { sends: true } });
    expect(e.status).toBe("stopped");
    expect(e.sends.every((s) => s.status === "skipped")).toBe(true);
  });
});

describe("unsubscribe and opt-outs", () => {
  it("the link opens the contact's choices and saves them; a changed link does not", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const deal = await createDeal(owner, "bulldog", dealInput());
    const link = D.unsubscribeLink(deal.customerId, "bulldog");
    const token = link.split("/u/")[1]!;
    expect(await D.optOutsByToken(token)).toMatchObject({ companyName: "Bulldog Remodel Group", firstName: "Dana", values: { dripsOff: false, smsOptOut: false } });
    expect(await D.optOutsByToken(token.slice(0, -2) + "xx")).toBeNull();
    expect(await D.optOutsByToken(`${deal.customerId}.degree.${token.split(".")[2]}`)).toBeNull();
    await D.saveOptOutsByToken(token, { dripsOff: true, blastsOff: true });
    const c = await db.customer.findUniqueOrThrow({ where: { id: deal.customerId } });
    expect(c).toMatchObject({ dripsOff: true, blastsOff: true, remindersOff: false, emailOptOut: false, smsOptOut: false });
    expect(await db.activity.count({ where: { customerId: c.id, type: "opt_out_changed" } })).toBe(1);
  });

  it("the contact list's Status filter", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const a = await createDeal(owner, "bulldog", dealInput());
    const b = await createDeal(owner, "bulldog", dealInput({ customerName: "Bad Mail", customerPhone: "(513) 555-0199", customerEmail: "" }));
    await db.customer.update({ where: { id: b.customerId }, data: { email: "bad@nowhere" } }); // as an import can leave it
    await D.setOptOuts(owner, a.customerId, { dripsOff: true, emailSuppressed: true });
    const names = async (status: string) => (await listCustomers(owner, { companyKind: "remodel", companyId: "bulldog", status })).map((c) => c.name).sort();
    expect(await names("drips_off")).toEqual(["Dana Sample"]);
    expect(await names("email_suppressed")).toEqual(["Dana Sample"]);
    expect(await names("invalid_email")).toEqual(["Bad Mail"]);
    expect(await names("invalid_phone")).toEqual([]);
    expect(await names("active")).toEqual(["Bad Mail", "Dana Sample"]);
    await db.customer.update({ where: { id: b.customerId }, data: { archivedAt: new Date() } });
    expect(await names("inactive")).toEqual(["Bad Mail"]);
  });
});
