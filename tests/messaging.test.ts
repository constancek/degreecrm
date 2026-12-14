// Phase 2: test mode, sending by email / text from templates (now or later), and staff notifications.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { setEmailClient, type EmailInput } from "@/lib/integrations/email";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import { emailHtml } from "@/lib/message-templates";
import { setPdfRenderer } from "@/lib/pdf";
import { listAlerts } from "@/lib/services/alerts";
import { createInvoice, markInvoiceViewed, markSent, recordInvoicePayment, saveInvoice } from "@/lib/services/invoices";
import { blockedReason, listTemplates, restoreTemplate, saveEmailSettings, saveTemplate, setSendMode } from "@/lib/services/messaging";
import { deliverNotification, notifySettings, saveNotifyPrefs, setCompanyNotify } from "@/lib/services/notify";
import { cancelMessage, composeMessage, messagesFor, sendDueMessages, sendMessage } from "@/lib/services/outbound";
import { processOutbox } from "@/lib/services/outbox";
import { createQuote, saveQuoteItem } from "@/lib/services/quotes";
import { createRemodelJob } from "@/lib/services/remodel-jobs";
import { makeUser, resetDb } from "./helpers";

const sentEmails: EmailInput[] = [];
const email = { async send(i: EmailInput) { sentEmails.push(i); return { id: `e${sentEmails.length}` }; } };
const quo = createMockQuoClient();

beforeEach(async () => {
  await resetDb();
  sentEmails.length = 0;
  quo.sent.length = 0;
  setEmailClient(email);
  setQuoClient(quo);
  setPdfRenderer(async () => Buffer.from("%PDF-test"));
});
afterAll(async () => {
  setEmailClient(null);
  setQuoClient(null);
  setPdfRenderer(null);
  await db.$disconnect();
});

const item = { name: "Vanity", description: "", qty: 1, unit: "ea", unitCents: 250_000, taxable: false, optional: false, textOnly: false, packageId: null };

async function setup() {
  const owner = await makeUser("owner", "owner@x.test");
  const customer = await db.customer.create({ data: { name: "Pat Sample", email: "pat@customer.test", phone: "+15135550142" } });
  const q = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Hall bath" });
  await saveQuoteItem(owner, q.id, null, item);
  await db.company.update({ where: { id: "bulldog" }, data: { emailFrom: "Bulldog Remodel Group <hello@bulldog.test>", replyEmail: "office@bulldog.test", textFrom: "+15135550100" } });
  return { owner, customer, q };
}

describe("test mode", () => {
  it("lets messages through only to the test list until the company goes live", () => {
    const c = { shortName: "Bulldog", sendMode: "test", testEmails: ["me@x.test"], testPhones: ["+15135550100"] };
    expect(blockedReason(c, "email", "ME@x.test")).toBeNull();
    expect(blockedReason(c, "email", "pat@customer.test")).toMatch(/test mode/);
    expect(blockedReason(c, "sms", "(513) 555-0100")).toBeNull();
    expect(blockedReason(c, "sms", "5135550142")).toMatch(/test mode/);
    expect(blockedReason({ ...c, sendMode: "live" }, "email", "pat@customer.test")).toBeNull();
  });

  it("only the owner changes it; addresses and numbers are cleaned up", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "f@x.test", ["bulldog"]);
    await expect(setSendMode(office, "bulldog", "live")).rejects.toThrow(/owner/);
    await saveEmailSettings(owner, "bulldog", { testEmails: "Me@X.test, me@x.test; other@x.test", testPhones: "(513) 555-0100\n513-555-0101", emailFrom: "Bulldog <hi@bulldog.test>", replyEmail: "", bccOnReceipt: "" });
    const c = await db.company.findUniqueOrThrow({ where: { id: "bulldog" } });
    expect(c.testEmails).toEqual(["me@x.test", "other@x.test"]);
    expect(c.testPhones).toEqual(["+15135550100", "+15135550101"]);
    await expect(saveEmailSettings(owner, "bulldog", { testEmails: "", testPhones: "12", emailFrom: "", replyEmail: "", bccOnReceipt: "" })).rejects.toThrow(/isn't a US phone/);
    await expect(saveEmailSettings(owner, "bulldog", { testEmails: "nope", testPhones: "", emailFrom: "", replyEmail: "", bccOnReceipt: "" })).rejects.toThrow(/isn't an email/);
  });
});

describe("sending a proposal", () => {
  it("fills the template, refuses a real customer in test mode, then emails the test address with button and PDF", async () => {
    const { owner, q } = await setup();
    const c = await composeMessage(owner, "quote", q.id, "email");
    expect(c.to).toBe("pat@customer.test");
    expect(c.subject).toBe("Your proposal from Bulldog Remodel Group");
    expect(c.body).toContain("Hi Pat Sample,");
    expect(c.body).toContain("{view-quote-button}");
    expect(c.problems.join(" ")).toMatch(/Test mode/);

    await expect(sendMessage(owner, "quote", q.id, { channel: "email", to: c.to, subject: c.subject, body: c.body, attachPdf: true })).rejects.toThrow(/test mode/);
    expect(sentEmails).toHaveLength(0);
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).status).toBe("draft");

    await db.company.update({ where: { id: "bulldog" }, data: { testEmails: ["me@x.test"] } });
    await sendMessage(owner, "quote", q.id, { channel: "email", to: "me@x.test", subject: c.subject, body: c.body, attachPdf: true });
    expect(sentEmails).toHaveLength(1);
    const e = sentEmails[0]!;
    expect(e).toMatchObject({ to: "me@x.test", from: "Bulldog Remodel Group <hello@bulldog.test>", replyTo: "office@bulldog.test", subject: c.subject });
    expect(e.html).toContain(">View proposal</a>");
    expect(e.text).toMatch(/\/q\/[\w-]+/);
    expect(e.attachments?.[0]?.content.toString()).toBe("%PDF-test");
    const after = await db.quote.findUniqueOrThrow({ where: { id: q.id } });
    expect(after.status).toBe("sent");
    expect((await messagesFor(owner, "quote", q.id)).map((m) => m.status)).toEqual(["sent"]);
  });

  it("texts the link from the company's number", async () => {
    const { owner, q } = await setup();
    await db.company.update({ where: { id: "bulldog" }, data: { testPhones: ["+15135550142"] } });
    const c = await composeMessage(owner, "quote", q.id, "sms");
    await sendMessage(owner, "quote", q.id, { channel: "sms", to: c.to, body: c.body });
    expect(quo.sent).toHaveLength(1);
    expect(quo.sent[0]!.to).toBe("+15135550142");
    expect(quo.sent[0]!.content).toMatch(/^Please see the attached quote from Bulldog Remodel Group https?:\/\/\S+\/q\/[\w-]+$/);
  });

  it("schedules for later; the tick sends it; a scheduled one can be cancelled", async () => {
    const { owner, q } = await setup();
    await db.company.update({ where: { id: "bulldog" }, data: { testEmails: ["me@x.test"] } });
    const now = new Date("2026-12-14T15:00:00Z");
    const at = new Date("2026-12-15T13:00:00Z");
    const r = await sendMessage(owner, "quote", q.id, { channel: "email", to: "me@x.test", subject: "Hi", body: "See {view-quote-button}", sendAt: at }, now);
    expect(r.scheduled).toBe(true);
    expect(sentEmails).toHaveLength(0);
    expect((await sendDueMessages(new Date("2026-12-15T12:59:00Z"))).sent).toBe(0);
    expect((await sendDueMessages(new Date("2026-12-15T13:00:30Z"))).sent).toBe(1);
    expect(sentEmails).toHaveLength(1);
    await expect(cancelMessage(owner, r.id)).rejects.toThrow(/already went out/);

    const r2 = await sendMessage(owner, "quote", q.id, { channel: "email", to: "me@x.test", subject: "Again", body: "x", sendAt: at }, now);
    await cancelMessage(owner, r2.id);
    expect((await sendDueMessages(new Date("2026-12-16T00:00:00Z"))).sent).toBe(0);
    await expect(sendMessage(owner, "quote", q.id, { channel: "email", to: "me@x.test", subject: "Old", body: "x", sendAt: new Date("2026-12-01T00:00:00Z") }, now)).rejects.toThrow(/future/);
  });

  it("needs a sender for Bulldog email, and won't text a customer who opted out", async () => {
    const { owner, q, customer } = await setup();
    await db.company.update({ where: { id: "bulldog" }, data: { emailFrom: "", sendMode: "live" } });
    await expect(sendMessage(owner, "quote", q.id, { channel: "email", to: "pat@customer.test", subject: "x", body: "x" })).rejects.toThrow(/No email sender/);
    await db.customer.update({ where: { id: customer.id }, data: { smsOptOut: true } });
    await expect(sendMessage(owner, "quote", q.id, { channel: "sms", to: "5135550142", body: "x" })).rejects.toThrow(/asked not to get texts/);
  });
});

describe("templates", () => {
  it("the owner edits the wording; the dialog uses it; restore brings back the default", async () => {
    const { owner, q } = await setup();
    await saveTemplate(owner, "bulldog", "proposal_email", { subject: "Proposal {proposal-number} for {first-name}", body: "Hello {first-name}! {view-quote-button} {missing-keyword}" });
    const c = await composeMessage(owner, "quote", q.id, "email");
    expect(c.subject).toMatch(/^Proposal BRG-P-\d+ for Pat$/);
    expect(c.body).toBe("Hello Pat! {view-quote-button} {missing-keyword}");
    expect((await listTemplates(owner, "bulldog")).find((t) => t.key === "proposal_email")?.edited).toBe(true);
    await restoreTemplate(owner, "bulldog", "proposal_email");
    expect((await composeMessage(owner, "quote", q.id, "email")).subject).toBe("Your proposal from Bulldog Remodel Group");
    await expect(saveTemplate(owner, "bulldog", "proposal_sms", { subject: "", body: "x".repeat(1601) })).rejects.toThrow(/1,600/);
    const office = await makeUser("office", "f@x.test", ["bulldog"]);
    await expect(saveTemplate(office, "bulldog", "proposal_sms", { subject: "", body: "Hi" })).rejects.toThrow(/owner/);
  });

  it("turns a button keyword on its own line into a button", () => {
    const html = emailHtml("Hi <b>\n{view-quote-button}\nThanks", "https://go.x/q/abc");
    expect(html).toContain('href="https://go.x/q/abc"');
    expect(html).toContain("Hi &lt;b&gt;");
  });
});

describe("staff notifications", () => {
  async function invoiceSetup() {
    const owner = await makeUser("owner", "owner@x.test");
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    const degreeOffice = await makeUser("office", "degree@x.test", ["degree"]);
    await db.user.update({ where: { id: office.id }, data: { phone: "+15135550111" } });
    const job = await createRemodelJob(owner, "bulldog", { title: "Kitchen", customerName: "Pat Doe", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", status: "in_progress", contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" });
    const inv = await createInvoice(owner, job.id);
    await saveInvoice(owner, inv.id, { title: "Kitchen", issuedOn: "2026-12-01", dueOn: "2026-12-08", taxCents: 0, notes: "", items: [{ description: "Deposit", qty: 1, unitCents: 100_000 }] }, inv.version);
    await markSent(owner, inv.id);
    return { owner, office, degreeOffice, inv };
  }

  it("emails and texts the people who asked, only in their company, respecting test mode and the company switch", async () => {
    const { owner, office, degreeOffice, inv } = await invoiceSetup();
    await saveNotifyPrefs(office, [{ event: "invoice_viewed", inApp: true, email: true, text: true }]);
    await saveNotifyPrefs(degreeOffice, [{ event: "invoice_viewed", inApp: true, email: true, text: false }]);
    await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "+15135550100", testEmails: ["office@x.test"], testPhones: ["+15135550111"] } });

    await markInvoiceViewed(inv.id);
    await markInvoiceViewed(inv.id); // only the first view counts
    await processOutbox();
    expect(sentEmails.map((e) => e.to)).toEqual(["office@x.test"]);
    expect(sentEmails[0]!.subject).toBe("Invoice viewed: Bulldog");
    expect(quo.sent.map((t) => t.to)).toEqual(["+15135550111"]);
    expect(quo.sent[0]!.content).toContain(`/jobs/`);

    // The bell has it for the office; their own "in app" switch hides it.
    expect((await listAlerts(office)).items.map((a) => a.what)).toContain("Invoice opened");
    await saveNotifyPrefs(office, [{ event: "invoice_viewed", inApp: false, email: true, text: true }]);
    expect((await listAlerts(office)).items.map((a) => a.what)).not.toContain("Invoice opened");

    // The owner switches the event off for Bulldog: nobody hears about it.
    await setCompanyNotify(owner, "bulldog", []);
    expect((await notifySettings(office, "bulldog")).events.find((e) => e.key === "invoice_viewed")?.companyOn).toBe(false);
    sentEmails.length = 0;
    const act = await db.activity.findFirstOrThrow({ where: { type: "invoice_viewed" } });
    await deliverNotification(act.id);
    expect(sentEmails).toHaveLength(0);
  });

  it("paid in full notifies, but not the person who recorded it; texts need a number", async () => {
    const { owner, office, inv } = await invoiceSetup();
    await saveNotifyPrefs(owner, [{ event: "invoice_paid", inApp: true, email: true, text: false }]);
    await saveNotifyPrefs(office, [{ event: "invoice_paid", inApp: true, email: true, text: false }]);
    await db.company.update({ where: { id: "bulldog" }, data: { sendMode: "live" } });
    await recordInvoicePayment(office, inv.id, { amountCents: 100_000, paidOn: "2026-12-02", method: "check", reference: "" });
    await processOutbox();
    expect(sentEmails.map((e) => e.to)).toEqual(["owner@x.test"]);
    await expect(saveNotifyPrefs(owner, [{ event: "invoice_paid", inApp: true, email: false, text: true }])).rejects.toThrow(/mobile number/);
  });
});
