import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createDeal, createDealEstimate, dealBoard, dealValue, getDeal, jobsOnOpenDeals, moveDeal, scheduleDeal, winDeal, addDealNote, deleteDeal } from "@/lib/services/deals";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const lead = (extra: object = {}) => ({
  title: "Basement finish", customerName: "Dana Sample", customerPhone: "(513) 555-0141", customerEmail: "", street: "4 Test Ave", city: "Mason", state: "OH", zip: "45040",
  source: "Thumbtack", stage: "cold" as const, valueCents: 2_500_000, notes: "", ...extra,
});

describe("Bulldog sales pipeline", () => {
  it("takes a lead from first contact to a scheduled job", async () => {
    const office = await makeUser("office", "f@x.test", ["bulldog"]);
    const deal = await createDeal(office, "bulldog", lead());
    expect(deal).toMatchObject({ stage: "cold", source: "Thumbtack", valueCents: 2_500_000 });
    expect(await db.customer.count({ where: { phone: "+15135550141" } })).toBe(1);

    // The estimate visit: 2 PM Eastern, and the deal moves to Estimate Scheduled.
    await scheduleDeal(office, deal.id, { date: "2026-12-16", time: "14:00", type: "On-Site Estimate", with: "Anthony" });
    let d = await getDeal(office, deal.id);
    expect(d.stage).toBe("estimate_scheduled");
    expect(d.appointmentAt?.toISOString()).toBe("2026-12-16T19:00:00.000Z");
    expect(d.activity.map((a) => a.body)).toContain("Stage changed to Estimate Scheduled");

    // Create estimate: an Estimating job at the deal's value, linked; the deal goes to In Draft.
    const est = await createDealEstimate(office, deal.id);
    expect(est).toMatchObject({ status: "estimating", totalCents: 2_500_000, companyId: "bulldog", title: "Basement finish" });
    await expect(createDealEstimate(office, deal.id)).rejects.toThrow(/already has its estimate/);
    await db.job.update({ where: { id: est.id }, data: { totalCents: 2_750_000 } });
    d = await getDeal(office, deal.id);
    expect(d.stage).toBe("in_draft");
    expect(dealValue(d)).toBe(2_750_000); // the estimate's price, once written up
    expect((await jobsOnOpenDeals("bulldog")).has(est.id)).toBe(true); // on the sales board, not the jobs board

    await moveDeal(office, deal.id, "proposal_sent");
    await addDealNote(office, deal.id, "Wants it done before spring");
    // Won: the estimate becomes the scheduled job; the deal leaves the board.
    const jobId = await winDeal(office, deal.id);
    expect(jobId).toBe(est.id);
    expect(await db.job.findUniqueOrThrow({ where: { id: est.id } })).toMatchObject({ status: "scheduled" });
    expect((await getDeal(office, deal.id)).stage).toBe("won");
    expect(await dealBoard(office, "bulldog")).toHaveLength(0);
    expect((await jobsOnOpenDeals("bulldog")).size).toBe(0);
    await expect(winDeal(office, deal.id)).rejects.toThrow(/already a job/);
  });

  it("won without an estimate makes a job at the deal's value", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const deal = await createDeal(owner, "bulldog", lead({ stage: "warm", valueCents: 900_000 }));
    const jobId = await moveDeal(owner, deal.id, "won");
    expect(await db.job.findUniqueOrThrow({ where: { id: jobId! } })).toMatchObject({ status: "scheduled", totalCents: 900_000, customerId: deal.customerId });
  });

  it("is Bulldog's only, and only the owner deletes", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    const bulldogOffice = await makeUser("office", "b@x.test", ["bulldog"]);
    await expect(createDeal(owner, "degree", lead())).rejects.toThrow(/remodeling company/);
    await expect(createDeal(degreeOnly, "bulldog", lead())).rejects.toThrow();
    const deal = await createDeal(bulldogOffice, "bulldog", lead());
    await expect(getDeal(degreeOnly, deal.id)).rejects.toThrow(/not found/);
    await expect(deleteDeal(bulldogOffice, deal.id)).rejects.toThrow(/Only the owner/);
    await deleteDeal(owner, deal.id);
    expect(await db.deal.count()).toBe(0);
  });
});
