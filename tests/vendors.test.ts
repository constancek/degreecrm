import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { vendorSummary } from "@/lib/services/purchase-orders";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("vendors", () => {
  it("adds up purchase orders and other job costs per vendor, ignoring case", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    const customer = await db.customer.create({ data: { name: "Sam Sample" } });
    const job = await db.job.create({ data: { companyId: "bulldog", number: "BRG-1001", customerId: customer.id, title: "Hall bath", status: "in_progress", totalCents: 0, depositCents: 0 } });
    const po = (number: string, vendor: string, extra: object, unitCents: number) =>
      db.purchaseOrder.create({ data: { companyId: "bulldog", jobId: job.id, number, vendor, ...extra, items: { create: [{ sortOrder: 0, description: "Tile", qty: 2, unitCents, status: "received" }] } } });
    await po("PO-1", "Home Depot", { status: "received", paid: true, orderedOn: "2026-12-01", taxCents: 100 }, 5_000);
    await po("PO-2", "home depot ", { status: "ordered", orderedOn: "2026-12-05" }, 1_000);
    await po("PO-3", "Lowe's", { status: "cancelled" }, 9_999);
    await db.jobExpense.create({ data: { companyId: "bulldog", jobId: job.id, date: "2026-12-08", category: "materials", vendor: "Home Depot", amountCents: 700 } });
    await db.jobExpense.create({ data: { companyId: "bulldog", jobId: job.id, date: "2026-12-02", category: "other", vendor: "Rumpke", amountCents: 45_000 } });

    expect(await vendorSummary(owner, "bulldog")).toEqual([
      { name: "Rumpke", orders: 0, openOrders: 0, materialsCents: 0, unpaidCents: 0, otherCostsCents: 45_000, lastOn: "2026-12-02" },
      { name: "Home Depot", orders: 2, openOrders: 1, materialsCents: 12_100, unpaidCents: 2_000, otherCostsCents: 700, lastOn: "2026-12-08" },
    ]);
    await expect(vendorSummary(degreeOnly, "bulldog")).rejects.toThrow(/access/);
  });
});
