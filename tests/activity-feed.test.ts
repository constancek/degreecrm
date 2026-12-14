import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { activityFeed } from "@/lib/services/activity-feed";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("activity feed", () => {
  it("shows the company's deal and job entries, filters by kind and person, pages back", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "b@x.test", ["bulldog"]);
    const customer = await db.customer.create({ data: { name: "Sam Sample" } });
    const deal = await db.deal.create({ data: { companyId: "bulldog", customerId: customer.id, title: "Kitchen" } });
    const job = await db.job.create({ data: { companyId: "bulldog", number: "BRG-1", customerId: customer.id, title: "Bath", status: "scheduled", totalCents: 0, depositCents: 0 } });
    const degreeJob = await db.job.create({ data: { companyId: "degree", number: "D-1", customerId: customer.id, title: "Furnace", status: "scheduled", totalCents: 0, depositCents: 0 } });
    const at = (m: number) => new Date(Date.UTC(2026, 11, 13, 12, m));
    await db.activity.create({ data: { type: "note", body: "Called Sam", dealId: deal.id, userId: office.id, createdAt: at(1) } });
    await db.activity.create({ data: { type: "quote_sent", body: "Proposal sent", jobId: job.id, userId: owner.id, createdAt: at(2) } });
    await db.activity.create({ data: { type: "job_scheduled", body: "Demo day", jobId: job.id, userId: owner.id, createdAt: at(3) } });
    await db.activity.create({ data: { type: "note", body: "Degree note", jobId: degreeJob.id, userId: owner.id, createdAt: at(4) } });

    expect((await activityFeed(owner, "bulldog")).rows.map((a) => a.body)).toEqual(["Demo day", "Proposal sent", "Called Sam"]);
    expect((await activityFeed(owner, "bulldog", { kind: "proposals" })).rows.map((a) => a.body)).toEqual(["Proposal sent"]);
    expect((await activityFeed(owner, "bulldog", { kind: "notes" })).rows.map((a) => a.body)).toEqual(["Called Sam"]);
    expect((await activityFeed(owner, "bulldog", { userId: office.id })).rows.map((a) => a.body)).toEqual(["Called Sam"]);
    expect((await activityFeed(owner, "bulldog", { before: at(3) })).rows.map((a) => a.body)).toEqual(["Proposal sent", "Called Sam"]);
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    await expect(activityFeed(degreeOnly, "bulldog")).rejects.toThrow();
  });

  it("Degree: leads and service jobs, Degree filter groups, techs as people; Bulldog-only office staff can't open it", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const tech = await makeUser("tech", "t@x.test");
    const customer = await db.customer.create({ data: { name: "Lee Ray" } });
    const lead = await db.lead.create({ data: { customerId: customer.id, title: "No heat", trade: "hvac" } });
    const bulldogJob = await db.job.create({ data: { companyId: "bulldog", number: "BRG-2", customerId: customer.id, title: "Deck", status: "scheduled", totalCents: 0, depositCents: 0 } });
    const at = (m: number) => new Date(Date.UTC(2026, 11, 13, 12, m));
    await db.activity.create({ data: { type: "stage_changed", body: "Moved to Scheduled", leadId: lead.id, userId: owner.id, createdAt: at(1) } });
    await db.activity.create({ data: { type: "visit_status", body: "On the way", leadId: lead.id, userId: tech.id, createdAt: at(2) } });
    await db.activity.create({ data: { type: "proposal_signed", body: "Signed", leadId: lead.id, createdAt: at(3) } });
    await db.activity.create({ data: { type: "note", body: "Bulldog note", jobId: bulldogJob.id, userId: owner.id, createdAt: at(4) } });

    const all = await activityFeed(owner, "degree");
    expect(all.rows.map((a) => a.body)).toEqual(["Signed", "On the way", "Moved to Scheduled"]);
    expect(all.rows[0]!.lead).toMatchObject({ id: lead.id, customer: { name: "Lee Ray" } });
    expect((await activityFeed(owner, "degree", { kind: "visits" })).rows.map((a) => a.body)).toEqual(["On the way"]);
    expect((await activityFeed(owner, "degree", { kind: "estimates" })).rows.map((a) => a.body)).toEqual(["Signed"]);
    expect((await activityFeed(owner, "degree", { kind: "leads" })).rows.map((a) => a.body)).toEqual(["Moved to Scheduled"]);
    expect((await activityFeed(owner, "degree", { userId: tech.id })).rows.map((a) => a.body)).toEqual(["On the way"]);
    const bulldogOnly = await makeUser("office", "b@x.test", ["bulldog"]);
    await expect(activityFeed(bulldogOnly, "degree")).rejects.toThrow();
  });
});
