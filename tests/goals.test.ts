// Monthly goals: what counts as collected and sold, per company, and who may set them.

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createInvoice, markSent, recordInvoicePayment, saveInvoice } from "@/lib/services/invoices";
import { createCustomer } from "@/lib/services/customers";
import { goalHistory, goalProgress, saveGoals } from "@/lib/services/goals";
import { createLead } from "@/lib/services/leads";
import { createRemodelJob } from "@/lib/services/remodel-jobs";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const TODAY = "2026-12-10";
const at = (ymd: string) => new Date(`${ymd}T17:00:00Z`);

it("Bulldog: collected = invoice payments this month, sold = accepted proposals and change orders; pace by day", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const job = await createRemodelJob(owner, "bulldog", { title: "Maple", customerName: "Pat", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", status: "in_progress", contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" });
  const inv = await createInvoice(owner, job.id);
  await saveInvoice(owner, inv.id, { title: "x", issuedOn: "2026-11-20", dueOn: "2026-12-08", taxCents: 0, notes: "", items: [{ description: "Deposit", qty: 1, unitCents: 500_000 }] }, inv.version);
  await markSent(owner, inv.id);
  await recordInvoicePayment(owner, inv.id, { amountCents: 100_000, paidOn: "2026-11-30", method: "check", reference: "" });
  await recordInvoicePayment(owner, inv.id, { amountCents: 250_000, paidOn: "2026-12-02", method: "check", reference: "" });
  const q = await db.quote.create({ data: { companyId: "bulldog", jobId: job.id, number: "BRG-P-9", token: "t9", acceptedAt: at("2026-12-04"), acceptedTotalCents: 2_000_000 } });
  await db.quote.create({ data: { companyId: "bulldog", jobId: job.id, number: "BRG-P-8", token: "t8", acceptedAt: at("2026-11-04"), acceptedTotalCents: 9_000_000 } });
  await db.changeOrder.create({ data: { companyId: "bulldog", quoteId: q.id, jobId: job.id, number: "BRG-CO-9", token: "c9", acceptedAt: at("2026-12-09"), acceptedTotalCents: 150_000 } });
  // Accepted later than today: not counted yet.
  await db.changeOrder.create({ data: { companyId: "bulldog", quoteId: q.id, jobId: job.id, number: "BRG-CO-10", token: "c10", acceptedAt: at("2026-12-20"), acceptedTotalCents: 1 } });

  let p = await goalProgress(owner, "bulldog", TODAY);
  expect(p).toMatchObject({ month: "2026-12", daysLeft: 21, collected: { doneCents: 250_000, goalCents: null, percent: null }, sold: { doneCents: 2_150_000 } });

  await saveGoals(owner, "bulldog", { collectedCents: 3_100_000, soldCents: 0 });
  p = await goalProgress(owner, "bulldog", TODAY);
  expect(p.collected).toEqual({ doneCents: 250_000, goalCents: 3_100_000, percent: 8, paceCents: 1_000_000 });
  expect(p.sold.goalCents).toBeNull();

  const h = await goalHistory(owner, "bulldog", TODAY, 2);
  expect(h.rows).toEqual([
    { month: "2026-12", collectedCents: 250_000, soldCents: 2_150_000 },
    { month: "2026-11", collectedCents: 100_000, soldCents: 9_000_000 },
  ]);
});

it("Degree: sold = signed estimates before tax; goals are the owner's", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const c = await createCustomer(owner, { name: "Lee", phone: "", email: "", type: "residential", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "" });
  const lead = await createLead(owner, { customerId: c.id, title: "No heat", trade: "hvac", source: "referral" });
  const p = await db.proposal.create({ data: { leadId: lead.id, version: 1, status: "signed", sentAt: at("2026-12-01"), signedAt: at("2026-12-03"), options: { create: { tier: "good", title: "Repair", sortOrder: 0, subtotalCents: 100_000, taxCents: 7_800, totalCents: 107_800 } } }, include: { options: true } });
  await db.proposal.update({ where: { id: p.id }, data: { signedOptionId: p.options[0]!.id } });
  expect((await goalProgress(owner, "degree", TODAY)).sold.doneCents).toBe(100_000);

  const office = await makeUser("office", "f@x.test", ["degree", "bulldog"]);
  await expect(saveGoals(office, "degree", { collectedCents: 1, soldCents: 1 })).rejects.toThrow(/owner/);
  await expect(goalProgress(office, "degree", TODAY)).rejects.toThrow(/owner/);
  await expect(saveGoals(owner, "degree", { collectedCents: -5, soldCents: null })).rejects.toThrow(/negative/);
});
