import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { dealAppointments } from "@/lib/services/deals";
import { easternMidnight } from "@/lib/services/dispatch";
import { workOrderList } from "@/lib/services/job-extras";
import { saveJobEvent } from "@/lib/services/job-schedule";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("appointments list", () => {
  it("splits coming up and the last 60 days, inside the company", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const customer = await db.customer.create({ data: { name: "Sam Sample" } });
    const deal = (title: string, at: string | null) => db.deal.create({ data: { companyId: "bulldog", customerId: customer.id, title, appointmentAt: at ? new Date(at) : null } });
    await deal("Later today", "2026-12-13T20:00:00Z");
    await deal("Next week", "2026-12-20T15:00:00Z");
    await deal("Last week", "2026-12-06T15:00:00Z");
    await deal("Long ago", "2026-09-01T15:00:00Z");
    await deal("No appointment", null);
    const start = easternMidnight("2026-12-13");
    expect((await dealAppointments(owner, "bulldog", "upcoming", start)).map((d) => d.title)).toEqual(["Later today", "Next week"]);
    expect((await dealAppointments(owner, "bulldog", "past", start)).map((d) => d.title)).toEqual(["Last week"]);
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    await expect(dealAppointments(degreeOnly, "bulldog", "upcoming", start)).rejects.toThrow();
  });
});

describe("work orders list", () => {
  it("lists live jobs, soonest next day first, with the crew on it", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const customer = await db.customer.create({ data: { name: "Sam Sample" } });
    const job = (n: string, status: "scheduled" | "completed" | "estimating") => db.job.create({ data: { companyId: "bulldog", number: n, customerId: customer.id, title: n, status, totalCents: 0, depositCents: 0 } });
    const a = await job("BRG-1", "scheduled");
    const b = await job("BRG-2", "scheduled");
    await job("BRG-3", "completed");
    await job("BRG-4", "estimating");
    const ana = await db.worker.create({ data: { kind: "sub", firstName: "Ana", lastName: "Tile", phone: "+15135550111", companyIds: ["bulldog"], status: "approved" } });
    const day = (startDate: string, crewIds: string[] = []) => ({ type: "work" as const, title: "", startDate, endDate: startDate, startTime: "", endTime: "", crewIds, userId: null, notes: "" });
    await saveJobEvent(owner, a.id, null, day("2026-12-01"));
    await saveJobEvent(owner, a.id, null, day("2026-12-22", [ana.id]));
    await saveJobEvent(owner, b.id, null, day("2026-12-15"));
    const rows = await workOrderList(owner, "bulldog", "2026-12-13");
    expect(rows.map((r) => [r.number, r.next?.startDate, r.next?.crew])).toEqual([
      ["BRG-2", "2026-12-15", []],
      ["BRG-1", "2026-12-22", ["Ana Tile"]],
    ]);
  });
});

describe("job costing", () => {
  it("lists live and recently finished jobs, worst margin first; owner only", async () => {
    const { jobCosting } = await import("@/lib/services/reports");
    const owner = await makeUser("owner", "o@x.test");
    const customer = await db.customer.create({ data: { name: "Sam Sample" } });
    const job = (n: string, status: "scheduled" | "completed" | "estimating", totalCents: number, completedAt?: Date) => db.job.create({ data: { companyId: "bulldog", number: n, customerId: customer.id, title: n, status, totalCents, depositCents: 0, completedAt } });
    const good = await job("BRG-1", "scheduled", 1_000_000);
    const bad = await job("BRG-2", "scheduled", 100_000);
    await job("BRG-3", "completed", 50_000, new Date("2025-01-01"));
    await job("BRG-4", "estimating", 50_000);
    const cost = (jobId: string, amountCents: number) => db.jobExpense.create({ data: { companyId: "bulldog", jobId, date: "2026-12-01", category: "other", amountCents } });
    await cost(good.id, 600_000);
    await cost(bad.id, 150_000);
    const r = await jobCosting(owner, "bulldog", "2026-12-13");
    expect(r.rows.map((x) => [x.number, x.profitCents, x.marginPercent])).toEqual([
      ["BRG-2", -50_000, -50],
      ["BRG-1", 400_000, 40],
    ]);
    expect(r).toMatchObject({ priceCents: 1_100_000, costCents: 750_000, profitCents: 350_000, marginPercent: 32 });
    const office = await makeUser("office", "b@x.test", ["bulldog"]);
    await expect(jobCosting(office, "bulldog", "2026-12-13")).rejects.toThrow(/owner/);
  });
});
