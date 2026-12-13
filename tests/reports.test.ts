// Reports: what counts, on which day, for which company, and who may look.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { reportRange } from "@/lib/report-range";
import { createInvoice, markSent, recordInvoicePayment, saveInvoice } from "@/lib/services/invoices";
import { createCustomer } from "@/lib/services/customers";
import { createLead } from "@/lib/services/leads";
import { createRemodelJob } from "@/lib/services/remodel-jobs";
import { contractReport, jobReport, moneyIn, moneyReport, owedReport, salesReport, visitReport } from "@/lib/services/reports";
import { addExpense } from "@/lib/services/work";
import type { StaffActor } from "@/lib/session";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const DEC = { from: "2026-12-01", to: "2026-12-31" };
const ALL = { from: "2020-01-01", to: "2100-01-01" };

it("works out date ranges", () => {
  const r = (q: object, today = "2026-12-12") => {
    const { from, to } = reportRange(q, today);
    return [from, to];
  };
  expect(r({})).toEqual(["2026-12-01", "2026-12-31"]);
  expect(r({ range: "last_month" }, "2027-01-31")).toEqual(["2026-12-01", "2026-12-31"]);
  expect(r({ range: "quarter" }, "2026-05-31")).toEqual(["2026-04-01", "2026-06-30"]);
  expect(r({ range: "year" })).toEqual(["2026-01-01", "2026-12-31"]);
  expect(r({ range: "last_year" })).toEqual(["2025-01-01", "2025-12-31"]);
  expect(r({ from: "2026-02-03", to: "2026-02-04" })).toEqual(["2026-02-03", "2026-02-04"]);
  expect(r({ from: "2026-02-31", to: "2026-03-04" })).toEqual(["2026-12-01", "2026-12-31"]);
  expect(r({ from: "2026-03-05", to: "2026-03-04" })).toEqual(["2026-12-01", "2026-12-31"]);
});

async function bulldog(owner: StaffActor) {
  const job = await createRemodelJob(owner, "bulldog", { title: "Maple kitchen", customerName: "Pat Doe", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", status: "in_progress", contractCents: 1_000_000, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" });
  const inv = await createInvoice(owner, job.id);
  await saveInvoice(owner, inv.id, { title: "x", issuedOn: "2026-12-01", dueOn: "2026-12-08", taxCents: 0, notes: "", items: [{ description: "Deposit", qty: 1, unitCents: 300_000 }] }, inv.version);
  await markSent(owner, inv.id);
  return { job, inv };
}

/** A Degree lead with two versions of an estimate, the second one signed: $1,000 + $78 tax. */
async function signedLead(owner: StaffActor) {
  const c = await createCustomer(owner, { name: "Lee", phone: "", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "" });
  const lead = await createLead(owner, { customerId: c.id, title: "No heat", trade: "hvac", source: "referral" });
  const option = { tier: "good" as const, title: "Repair", sortOrder: 0, subtotalCents: 100_000, taxCents: 7_800, totalCents: 107_800 };
  await db.proposal.create({ data: { leadId: lead.id, version: 1, status: "superseded", sentAt: new Date(), options: { create: option } } });
  const p = await db.proposal.create({ data: { leadId: lead.id, version: 2, status: "signed", sentAt: new Date(), signedAt: new Date(), options: { create: option } }, include: { options: true } });
  await db.proposal.update({ where: { id: p.id }, data: { signedOptionId: p.options[0]!.id } });
  const job = await db.job.create({ data: { companyId: "degree", leadId: lead.id, proposalId: p.id, customerId: c.id, title: "No heat", status: "completed", totalCents: 107_800, depositCents: 50_000, completedAt: new Date("2026-12-03T15:00:00Z") } });
  return { lead, job, proposal: p };
}

describe("Bulldog", () => {
  it("counts payments, costs, bills and what's owed", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const { job, inv } = await bulldog(owner);
    await recordInvoicePayment(owner, inv.id, { amountCents: 100_000, paidOn: "2026-12-02", method: "check", reference: "" });
    await addExpense(owner, job.id, { date: "2026-12-31", category: "permit", vendor: "", note: "", amountCents: 5_000 });
    await addExpense(owner, job.id, { date: "2027-01-01", category: "permit", vendor: "", note: "", amountCents: 7_000 });
    const cash = await moneyReport(owner, "bulldog", DEC);
    expect(cash).toMatchObject({ inCents: 100_000, outCents: 5_000, methods: [{ method: "Check", amountCents: 100_000 }] });
    expect(cash.months).toEqual([{ month: "2026-12", inCents: 100_000, materialsCents: 0, crewCents: 0, otherCents: 5_000, leftCents: 95_000 }]);
    const owed = await owedReport(owner, "bulldog", "2027-01-10");
    expect(owed.rows).toMatchObject([{ who: "Pat Doe", amountCents: 200_000, daysLate: 33 }]);
    expect(owed.buckets.map((b) => b.amountCents)).toEqual([0, 0, 200_000, 0]);
    expect((await owedReport(owner, "bulldog", "2026-12-08")).buckets[0]!.amountCents).toBe(200_000);
    expect(await contractReport(owner, "bulldog", ALL)).toMatchObject({ jobs: 1, contractCents: 1_000_000, invoices: 1, billedCents: 300_000 });
    expect((await jobReport(owner, "bulldog", ALL)).rows).toEqual([]);
    await db.job.update({ where: { id: job.id }, data: { status: "completed", completedAt: new Date("2026-12-31T23:00:00Z") } });
    expect(await jobReport(owner, "bulldog", DEC)).toMatchObject({ priceCents: 1_000_000, costCents: 12_000, profitCents: 988_000, marginPercent: 99 });
    // Nothing of Bulldog's shows up in Degree's numbers.
    expect((await moneyReport(owner, "degree", ALL)).inCents).toBe(0);
    expect((await owedReport(owner, "degree", "2027-01-10")).totalCents).toBe(0);
  });
});

describe("Degree", () => {
  it("counts a lead once however many estimates it got, before tax", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const { lead } = await signedLead(owner);
    await createLead(owner, { customerId: lead.customerId, title: "Leak", trade: "plumbing", source: "phone" });
    const sales = await salesReport(owner, ALL);
    expect(sales.all).toMatchObject({ leads: 2, estimates: 1, sold: 1, soldCents: 100_000, averageCents: 100_000, closePercent: 100 });
    expect(sales.sources.map((s) => [s.label, s.leads, s.soldCents])).toEqual([["Referral", 1, 100_000], ["Phone call", 1, 0]]);
    expect((await jobReport(owner, "degree", DEC)).rows).toMatchObject([{ customer: "Lee", priceCents: 100_000, finishedOn: "2026-12-03" }]);
  });

  it("puts payments on the Eastern day, skips failed ones, and leaves the balance owed", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const { job, proposal, lead } = await signedLead(owner);
    // 11 pm on Dec 31 in Cincinnati is already January in UTC.
    await db.payment.create({ data: { proposalId: proposal.id, jobId: job.id, kind: "deposit", method: "card", amountCents: 50_000, status: "succeeded", createdAt: new Date("2027-01-01T04:00:00Z") } });
    await db.payment.create({ data: { jobId: job.id, kind: "final", method: "card", amountCents: 9_999, status: "failed", createdAt: new Date("2026-12-05T15:00:00Z") } });
    expect(await moneyIn(owner, "degree", DEC)).toEqual([{ date: "2026-12-31", who: "Lee", what: "Deposit, No heat", method: "Card", amountCents: 50_000 }]);
    expect((await owedReport(owner, "degree", "2026-12-13")).rows).toMatchObject([{ who: "Lee", amountCents: 57_800, daysLate: 10 }]);
    const tech = await makeUser("tech", "t@x.test");
    await db.visit.create({ data: { leadId: lead.id, kind: "job", techId: tech.id, start: new Date(), end: new Date(), status: "done", completedAt: new Date("2026-12-03T15:00:00Z") } });
    expect(await visitReport(owner, DEC)).toEqual([{ name: "t", estimates: 0, jobs: 1 }]);
  });
});

it("is for the owner only", async () => {
  const office = await makeUser("office", "b@x.test", ["bulldog", "degree"]);
  for (const run of [() => moneyReport(office, "bulldog", ALL), () => moneyIn(office, "bulldog", ALL), () => owedReport(office, "bulldog"), () => jobReport(office, "bulldog", ALL), () => salesReport(office, ALL), () => visitReport(office, ALL), () => contractReport(office, "bulldog", ALL)]) await expect(run()).rejects.toThrow("for the owner");
});
