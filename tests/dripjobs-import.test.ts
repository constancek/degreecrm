import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { importDripJobs, previewDripJobsImport } from "@/lib/services/dripjobs-import";
import { customerMoney } from "@/lib/services/customers";
import { invoiceSums } from "@/lib/invoice-labels";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

// Made-up records in the shape the DripJobs copy file uses.
const contact = (ref: string, name: string, phone: string | null, extra: object = {}) => ({
  ref, name, phone, email: null, street: "9 Sample Rd", unit: null, city: "Fairfield", state: "OH", zip: "45014", source: "Thumbtack", since: "2026-09-17", notes: [], ...extra,
});
const FILE = {
  format: "dripjobs-export-1",
  customers: [
    contact("dj-contact:a", "Sam Sample", "(513) 555-0101", { notes: [{ text: "Wants a walk-in shower", at: "2026-09-21T16:04:00-05:00", category: "Call Summary" }] }),
    contact("dj-contact:b", "Lee Already", "(513) 555-0102"),
    contact("dj-contact:c", "Twin Lead", "(513) 555-0103"),
    contact("dj-contact:d", "Twin Lead", "(513) 555-0103"),
  ],
  jobs: [
    {
      ref: "dj-job:1", customerRef: "dj-contact:a", title: "Kitchen package", status: "scheduled", stage: "Materials Pending", contractCents: 1_085_500,
      startDate: null, endDate: null, signedOn: "2026-11-05",
      invoices: [{
        ref: "dj-invoice:900", number: "900", issuedOn: "2026-11-05", dueOn: "2026-11-05", taxCents: 85_500, totalCents: 1_085_500,
        items: [{ description: "Kitchen package", qty: 1, unitCents: 1_100_000 }, { description: "Promo", qty: 1, unitCents: -100_000 }],
        payments: [{ ref: "dj-payment:1", amountCents: 500_000, paidOn: "2026-11-05", method: "check", reference: "832 (deposit)" }],
      }],
    },
    {
      ref: "dj-proposal:2", customerRef: "dj-contact:b", title: "Chimney", status: "estimating", stage: "Proposal sent", contractCents: 450_000,
      startDate: null, endDate: null, signedOn: null, invoices: [],
      proposal: { number: "2", date: "2026-11-10", items: [{ description: "Chimney", qty: 1, unitCents: 450_000, taxCents: 0 }] },
    },
  ],
  deals: [
    { ref: "dj-deal:10", customerRef: "dj-contact:b", title: "Chimney", stage: "proposal_sent", source: "Thumbtack", valueCents: 450_000, createdOn: "2026-11-09", updatedOn: "2026-11-12", appointment: null, jobRef: "dj-proposal:2" },
    { ref: "dj-deal:11", customerRef: "dj-contact:c", title: "Basement", stage: "estimate_scheduled", source: "Website", valueCents: 0, createdOn: "2026-11-01", updatedOn: "2026-11-01",
      appointment: { at: "2026-11-05T14:00:00-05:00", type: "On-Site Estimate", with: "Anthony Smith" }, jobRef: null },
  ],
};
const raw = JSON.stringify(FILE);

describe("copy from DripJobs", () => {
  it("shows what it will do, copies once, and keeps the money exact", async () => {
    const owner = await makeUser("owner", "o@x.test");
    await db.customer.create({ data: { name: "Lee (already here)", phone: "+15135550102" } });

    const seen = await previewDripJobsImport(owner, raw);
    expect(seen).toMatchObject({ customers: { add: 2, matched: 2, already: 0 }, notes: 1, jobs: { add: 2, already: 0 }, invoices: 1, payments: { count: 1, cents: 500_000 }, owedCents: 585_500, deals: { add: 2, valueCents: 450_000 } });
    expect(await db.job.count()).toBe(0); // the preview saved nothing

    await importDripJobs(owner, raw);
    const sam = await db.customer.findFirstOrThrow({ where: { importRef: "dj-contact:a" }, include: { properties: true, activities: true } });
    expect(sam).toMatchObject({ name: "Sam Sample", phone: "+15135550101" });
    expect(sam.createdAt.toISOString().slice(0, 10)).toBe("2026-09-17");
    expect(sam.notes).toContain("Lead source: Thumbtack");
    expect(sam.properties[0]).toMatchObject({ street: "9 Sample Rd", city: "Fairfield" });
    expect(sam.activities.find((a) => a.type === "note")?.body).toBe("Wants a walk-in shower");
    expect(await db.customer.count({ where: { name: "Twin Lead" } })).toBe(1); // the same person twice in DripJobs
    expect(await db.customer.count({ where: { phone: "+15135550102" } })).toBe(1); // matched by phone, not duplicated

    const job = await db.job.findFirstOrThrow({ where: { importRef: "dj-job:1" }, include: { invoices: { include: { items: true, payments: true } } } });
    expect(job).toMatchObject({ companyId: "bulldog", status: "scheduled", totalCents: 1_085_500, customerId: sam.id, leadId: null });
    expect(job.number).toMatch(/^BRG-\d+$/);
    const inv = job.invoices[0]!;
    expect(inv).toMatchObject({ status: "sent", notes: "DripJobs invoice #900" });
    expect(invoiceSums(inv, "2026-12-13")).toMatchObject({ totalCents: 1_085_500, paidCents: 500_000, balanceCents: 585_500 });
    expect(inv.payments[0]).toMatchObject({ method: "check", reference: "832 (deposit)", paidOn: "2026-11-05" });
    expect(await customerMoney(owner, sam.id, "2026-12-13")).toMatchObject({ paidCents: 500_000, owedCents: 585_500, unpaidInvoices: 1 });

    const est = await db.job.findFirstOrThrow({ where: { importRef: "dj-proposal:2" } });
    expect(est).toMatchObject({ status: "estimating", totalCents: 450_000 });
    expect(est.notes).toContain("DripJobs proposal #2");

    // Running it again adds nothing.
    // Deals land on the sales pipeline; the proposal already copied becomes the deal's estimate.
    const chimney = await db.deal.findUniqueOrThrow({ where: { importRef: "dj-deal:10" } });
    expect(chimney).toMatchObject({ stage: "proposal_sent", jobId: est.id, companyId: "bulldog", valueCents: 450_000 });
    expect(chimney.createdAt.toISOString().slice(0, 10)).toBe("2026-11-09");
    const basement = await db.deal.findUniqueOrThrow({ where: { importRef: "dj-deal:11" } });
    expect(basement).toMatchObject({ appointmentType: "On-Site Estimate", appointmentWith: "Anthony Smith", jobId: null });
    expect(basement.appointmentAt?.toISOString()).toBe("2026-11-05T19:00:00.000Z");

    expect(await previewDripJobsImport(owner, raw)).toMatchObject({ customers: { add: 0 }, notes: 0, jobs: { add: 0, already: 2 }, invoices: 0, deals: { add: 0, already: 2 } });
    await importDripJobs(owner, raw);
    expect(await db.deal.count()).toBe(2);
    expect(await db.job.count()).toBe(2);
    expect(await db.invoicePayment.count()).toBe(1);
    expect(await db.activity.count({ where: { type: "note" } })).toBe(1);
  });

  it("refuses files that don't add up, and anyone but the owner", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "f@x.test", ["bulldog"]);
    await expect(previewDripJobsImport(office, raw)).rejects.toThrow(/Only the owner/);
    await expect(previewDripJobsImport(owner, "not json")).rejects.toThrow(/isn't a DripJobs copy file/);
    const bad = structuredClone(FILE);
    bad.jobs[0]!.invoices[0]!.taxCents = 1;
    await expect(previewDripJobsImport(owner, JSON.stringify(bad))).rejects.toThrow(/don't add up/);
    const orphan = structuredClone(FILE);
    orphan.jobs[0]!.customerRef = "dj-contact:nobody";
    await expect(previewDripJobsImport(owner, JSON.stringify(orphan))).rejects.toThrow(/isn't in the file/);
    const lostDeal = structuredClone(FILE);
    lostDeal.deals[0]!.customerRef = "dj-contact:nobody";
    await expect(previewDripJobsImport(owner, JSON.stringify(lostDeal))).rejects.toThrow(/Deal "Chimney" points to a customer/);
  });
});
