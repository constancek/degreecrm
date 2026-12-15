// Customer statements: current (open invoices) and date range, the private link, email/text through outbound.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { setEmailClient, type EmailInput } from "@/lib/integrations/email";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import { setPdfRenderer } from "@/lib/pdf";
import { createInvoice, markSent, recordInvoicePayment, saveInvoice } from "@/lib/services/invoices";
import { composeMessage, messagesFor, sendMessage } from "@/lib/services/outbound";
import { createRemodelJob } from "@/lib/services/remodel-jobs";
import { createStatement, getStatement, listStatements, statementByToken } from "@/lib/services/statements";
import type { StaffActor } from "@/lib/session";
import { makeUser, resetDb } from "./helpers";

const sentEmails: EmailInput[] = [];
const quo = createMockQuoClient();
beforeEach(async () => {
  await resetDb();
  sentEmails.length = 0;
  quo.sent.length = 0;
  setEmailClient({ async send(i: EmailInput) { sentEmails.push(i); return { id: `e${sentEmails.length}` }; } });
  setQuoClient(quo);
  setPdfRenderer(async () => Buffer.from("%PDF-test"));
});
afterAll(async () => {
  setEmailClient(null);
  setQuoClient(null);
  setPdfRenderer(null);
  // The e2e run shares this database and expects Bulldog without a texting number.
  await resetDb();
  await db.$disconnect();
});

async function bill(owner: StaffActor, jobId: string, cents: number, issuedOn: string, dueOn: string, paid = 0) {
  const inv = await createInvoice(owner, jobId);
  await saveInvoice(owner, inv.id, { title: "", issuedOn, dueOn, taxCents: 0, notes: "", items: [{ description: "Work", qty: 1, unitCents: cents }] }, inv.version);
  await markSent(owner, inv.id);
  if (paid) await recordInvoicePayment(owner, inv.id, { amountCents: paid, paidOn: issuedOn, method: "check", reference: "", isDeposit: true });
  return inv;
}

async function setup() {
  const owner = await makeUser("owner", "owner@x.test");
  const job = await createRemodelJob(owner, "bulldog", { title: "Kitchen", customerName: "Pat Doe", customerPhone: "5135550142", customerEmail: "pat@customer.test", street: "1 Main St", city: "Mason", state: "OH", zip: "45040", status: "in_progress", contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" });
  const a = await bill(owner, job.id, 100_000, "2026-10-01", "2026-10-15", 100_000); // paid
  const b = await bill(owner, job.id, 50_000, "2026-11-01", "2026-11-15", 20_000); // overdue, part paid
  const c = await bill(owner, job.id, 30_000, "2026-12-01", "2099-01-01"); // open
  await createInvoice(owner, job.id); // a draft never shows
  return { owner, job, customerId: job.customerId!, a, b, c };
}

describe("statements", () => {
  it("current shows open invoices only; a range shows every invoice dated in it and its payments", async () => {
    const { owner, customerId, b, c } = await setup();
    const cur = await getStatement(owner, (await createStatement(owner, "bulldog", customerId, { kind: "current" })).id);
    expect(cur.rows.map((r) => r.id)).toEqual([b.id, c.id]);
    expect(cur.totals).toEqual({ billedCents: 80_000, paidCents: 20_000, balanceCents: 60_000, overdueCents: 30_000 });
    expect(cur.payments.map((p) => p.amountCents)).toEqual([20_000]);

    const range = await getStatement(owner, (await createStatement(owner, "bulldog", customerId, { kind: "range", fromOn: "2026-10-01", toOn: "2026-11-30" })).id);
    expect(range.rows.map((r) => r.number)).toHaveLength(2);
    expect(range.totals).toMatchObject({ billedCents: 150_000, paidCents: 120_000, balanceCents: 30_000 });
    expect(range.payments.map((p) => [p.amountCents, p.isDeposit])).toEqual([
      [100_000, true],
      [20_000, true],
    ]);
    await expect(createStatement(owner, "bulldog", customerId, { kind: "range", fromOn: "2026-12-01", toOn: "2026-11-01" })).rejects.toThrow("before the start");
    expect(await listStatements(owner, "bulldog", customerId)).toHaveLength(2);
  });

  it("opens by private link only, and only for people in the company", async () => {
    const { owner, customerId } = await setup();
    const st = await createStatement(owner, "bulldog", customerId, { kind: "current" });
    expect((await statementByToken(st.token))?.totals.balanceCents).toBe(60_000);
    expect(await statementByToken("x".repeat(30))).toBeNull();
    const degree = await makeUser("office", "d@x.test", ["degree"]);
    await expect(getStatement(degree, st.id)).rejects.toThrow("not found");
    await expect(createStatement(degree, "bulldog", customerId, { kind: "current" })).rejects.toThrow("access");
    await expect(createStatement(owner, "degree", customerId, { kind: "current" })).rejects.toThrow("Bulldog customers");
  });

  it("emails (with the PDF) and texts the statement link from the templates", async () => {
    const { owner, customerId } = await setup();
    await db.company.update({ where: { id: "bulldog" }, data: { emailFrom: "Bulldog <hello@bulldog.test>", textFrom: "+15135550100", sendMode: "live" } });
    const st = await createStatement(owner, "bulldog", customerId, { kind: "current" });
    const e = await composeMessage(owner, "statement", st.id, "email");
    expect(e).toMatchObject({ to: "pat@customer.test", pdf: true });
    expect(e.subject).toBe("Bulldog Remodel Group Statement");
    expect(e.body).toContain("Balance due: $600.00");
    await sendMessage(owner, "statement", st.id, { channel: "email", to: e.to, subject: e.subject, body: e.body, attachPdf: true });
    expect(sentEmails[0]!.attachments?.[0]?.filename).toBe("Statement.pdf");
    expect(sentEmails[0]!.html).toContain(`/s/${st.token}`);
    const t = await composeMessage(owner, "statement", st.id, "sms");
    await sendMessage(owner, "statement", st.id, { channel: "sms", to: t.to, body: t.body });
    expect(quo.sent[0]!.content).toContain(`Balance due: $600.00. http`);
    expect(quo.sent[0]!.content).toContain(`/s/${st.token}`);
    expect((await messagesFor(owner, "statement", st.id)).map((m) => m.status)).toEqual(["sent", "sent"]);
    const acts = await db.activity.findMany({ where: { customerId, type: { in: ["message_emailed", "message_texted"] } } });
    expect(acts).toHaveLength(2);
  });
});
