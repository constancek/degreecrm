// Offline payment requests, the proposal's payment schedule on an invoice, "Start drip" on an estimate, notes from a job card.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createAppointment, type AppointmentFormInput } from "@/lib/services/appointments";
import { estimateDrips, saveSequence, setDefaultSequence } from "@/lib/services/drips";
import { createInvoice, getInvoice, listInvoices, markSent, paymentSchedule, recordInvoicePayment, requestOfflinePayment, saveInvoice } from "@/lib/services/invoices";
import { addJobNote } from "@/lib/services/job-extras";
import { approveWithoutSignature, createQuote, getQuote, saveQuoteItem } from "@/lib/services/quotes";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const DAY = "2026-12-01";
async function approved() {
  const owner = await makeUser("owner", "o@x.test");
  const customer = await db.customer.create({ data: { name: "Jay Sample", phone: "+15135550188" } });
  const { id } = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Kitchen" });
  await db.quote.update({ where: { id }, data: { taxRateBps: 0, depositBps: 2_000 } });
  await db.quoteMilestone.createMany({ data: [{ quoteId: id, label: "Cabinets delivered", percentBps: 3_000, sortOrder: 0 }] });
  await saveQuoteItem(owner, id, null, { name: "Cabinets", description: "", qty: 1, unit: "ea", unitCents: 1_000_000, taxable: false, optional: false, textOnly: false, packageId: null });
  await approveWithoutSignature(owner, id, { signerName: "Jay Sample" });
  const q = await getQuote(owner, id);
  return { owner, q, jobId: q.jobId };
}
const save = async (owner: Awaited<ReturnType<typeof makeUser>>, id: string, items: { description: string; qty: number; unitCents: number }[]) => {
  const inv = await getInvoice(owner, id);
  await saveInvoice(owner, id, { title: "Progress", issuedOn: DAY, dueOn: DAY, taxCents: 0, notes: "", items }, inv.version);
};

describe("paying another way", () => {
  it("flags the invoice once, tells the office, and stops counting when money comes in", async () => {
    const { owner, jobId } = await approved();
    const { id, token } = await createInvoice(owner, jobId);
    await save(owner, id, [{ description: "Work", qty: 1, unitCents: 50_000 }]);
    await expect(requestOfflinePayment(token, "")).rejects.toThrow(/not found/); // a draft
    await markSent(owner, id);
    await requestOfflinePayment(token, "Check in the mail Friday");
    await requestOfflinePayment(token, "again");
    const inv = await getInvoice(owner, id);
    expect(inv).toMatchObject({ offlineRequested: true, offlineNote: "Check in the mail Friday", paidCents: 0 });
    expect((await listInvoices(owner, { companyId: "bulldog", filter: "offline" })).map((i) => i.id)).toEqual([id]);
    const told = await db.activity.findMany({ where: { type: "invoice_offline_requested" } });
    expect(told).toHaveLength(1);
    expect(told[0]!.userId).toBeNull();

    // A part payment answers the request; they can ask again about the rest.
    await recordInvoicePayment(owner, id, { amountCents: 20_000, paidOn: DAY, method: "check", reference: "1" });
    expect((await getInvoice(owner, id)).offlineRequested).toBe(false);
    await requestOfflinePayment(token, "The rest in cash");
    expect((await getInvoice(owner, id)).offlineRequested).toBe(true);
    await recordInvoicePayment(owner, id, { amountCents: 30_000, paidOn: DAY, method: "cash", reference: "" });
    expect(await listInvoices(owner, { companyId: "bulldog", filter: "offline" })).toEqual([]);
    await expect(requestOfflinePayment(token, "")).rejects.toThrow(/Nothing is owed/);
  });
});

describe("the payment schedule on an invoice", () => {
  it("lists the approved proposal's payments and which invoice each is on", async () => {
    const { owner, q, jobId } = await approved();
    const { id, number } = await createInvoice(owner, jobId);
    const before = (await paymentSchedule(owner, id))!;
    expect(before.rows.map((r) => [r.label, r.cents])).toEqual([["Deposit", 200_000], ["Cabinets delivered", 300_000], ["Remaining balance", 500_000]]);
    // Approval drafted the deposit invoice.
    expect(before.rows[0]!.invoice).not.toBeNull();
    expect(before.rows[1]!.invoice).toBeNull();
    const row = before.rows[1]!;
    expect(row.line).toBe(`Cabinets delivered, proposal ${q.number}`);
    await save(owner, id, [{ description: row.line, qty: 1, unitCents: row.cents }]);
    expect((await paymentSchedule(owner, id))!.rows[1]!.invoice).toMatchObject({ number });
  });

  it("has none without an approved proposal", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const customer = await db.customer.create({ data: { name: "Jay Sample", phone: "+15135550188" } });
    const q = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Bath" });
    const { jobId } = await getQuote(owner, q.id);
    const inv = await createInvoice(owner, jobId);
    expect(await paymentSchedule(owner, inv.id)).toBeNull();
    const other = await makeUser("office", "deg@x.test", ["degree"]);
    await expect(paymentSchedule(other, inv.id)).rejects.toThrow();
  });
});

describe("Start drip on an On-Site Estimate", () => {
  const form = (over: Partial<AppointmentFormInput>): AppointmentFormInput => ({ type: "On-Site Estimate", firstName: "Dana", lastName: "Sample", color: "purple", date: "2031-05-06", start: "13:00", end: "14:00", ...over });
  const running = async (dealId: string) => (await db.dripEnrollment.findMany({ where: { dealId, status: "active" }, include: { sequence: true } })).map((e) => e.sequence.name);

  it("starts the usual one, a picked one, or none", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const step = (sequenceId: string) => db.dripStep.create({ data: { sequenceId, name: "Hello", waitMinutes: 60, method: "email", subject: "Hi", body: "Hi" } });
    const usual = await saveSequence(owner, "bulldog", null, { board: "deal", stageKey: "estimate_scheduled", name: "Usual" });
    const other = await saveSequence(owner, "bulldog", null, { board: "deal", stageKey: "estimate_scheduled", name: "Other" });
    const elsewhere = await saveSequence(owner, "bulldog", null, { board: "deal", stageKey: "cold", name: "Cold" });
    await step(usual.id);
    await step(other.id);
    await setDefaultSequence(owner, "bulldog", usual.id);
    expect((await estimateDrips(owner, "bulldog")).drips.map((d) => d.name)).toEqual(["Usual", "Other"]);

    const made = async (drip: string) => {
      const r = await createAppointment(owner, "bulldog", form({ drip }));
      if ("conflicts" in r) throw new Error("conflict");
      return r.id;
    };
    expect(await running(await made(""))).toEqual(["Usual"]);
    expect(await running(await made(usual.id))).toEqual(["Usual"]);
    expect(await running(await made(other.id))).toEqual(["Other"]);
    expect(await running(await made("none"))).toEqual([]);
    const deals = await db.deal.count();
    await expect(made(elsewhere.id)).rejects.toThrow(/drip/);
    expect(await db.deal.count()).toBe(deals); // refused before anything was made
  });
});

describe("a note from a job card", () => {
  it("goes on the job's activity", async () => {
    const { owner, jobId } = await approved();
    await addJobNote(owner, jobId, " Gate code is at the office ");
    expect((await db.activity.findFirstOrThrow({ where: { jobId, type: "note" } })).body).toBe("Gate code is at the office");
    await expect(addJobNote(owner, jobId, " ")).rejects.toThrow(/Write the note/);
    await expect(addJobNote(await makeUser("office", "deg@x.test", ["degree"]), jobId, "x")).rejects.toThrow();
  });
});
