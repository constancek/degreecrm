import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { csv } from "@/lib/csv";
import { adjustPrices, applyPriceBookImport, planPriceBookImport, priceBookRows } from "@/lib/services/pricebook";
import { makeUser, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
  await db.priceBookItem.deleteMany();
});
afterAll(() => db.$disconnect());

describe("price book tools", () => {
  it("round-trips the CSV, imports adds and updates, and raises prices by a percent", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const tech = await makeUser("tech", "t@x.test");
    await db.priceBookItem.create({ data: { name: "Capacitor", trade: "hvac", category: "material", sku: "CAP-45", unit: "ea", costCents: 1200, priceCents: 8900 } });
    await db.priceBookItem.create({ data: { name: "Trip fee", trade: null, category: "fee", unit: "ea", priceCents: 7900 } });

    const rows = await priceBookRows();
    expect(rows[0]).toEqual(["Name", "Trade", "Category", "SKU", "Unit", "Cost", "Price", "Description", "Active"]);
    expect(rows.slice(1).map((r) => [r[0], r[1], r[6]])).toEqual([
      ["Capacitor", "HVAC", "89.00"],
      ["Trip fee", "All", "79.00"],
    ]);

    const file = csv([
      ["Name", "Trade", "Category", "SKU", "Unit", "Cost", "Price", "Active"],
      ["Capacitor 45/5", "HVAC", "material", "CAP-45", "ea", "12.00", "95.00", "yes"],
      ["Trip fee", "All", "fee", "", "ea", "", "79.00", "yes"],
      ["Flush water heater", "Plumbing", "labor", "", "job", "", "$189", ""],
      ["Bad row", "Roofing", "labor", "", "ea", "", "10", ""],
    ]);
    await expect(planPriceBookImport(tech, file)).rejects.toThrow(/owner/);
    const plan = await planPriceBookImport(owner, file);
    expect(plan.rows.map((r) => [r.name, r.action])).toEqual([
      ["Capacitor 45/5", "update"],
      ["Trip fee", "same"],
      ["Flush water heater", "add"],
    ]);
    expect(plan.rows[0]!.changes).toEqual(["name", "price 89.00 → 95.00"]);
    expect(plan.errors).toEqual([{ row: 5, message: 'Trade "Roofing" isn\'t HVAC, Plumbing, Electrical or All' }]);
    expect(await applyPriceBookImport(owner, file)).toEqual({ added: 1, updated: 1, skipped: 1 });
    expect(await db.priceBookItem.count()).toBe(3);

    const preview = await adjustPrices(owner, { percent: 5, trade: "hvac", category: "all", round: "dollar" }, false);
    expect(preview).toEqual({ count: 1, examples: [expect.objectContaining({ name: "Capacitor 45/5", from: 9500, to: 10000 })] });
    expect((await db.priceBookItem.findFirstOrThrow({ where: { sku: "CAP-45" } })).priceCents).toBe(9500);
    await adjustPrices(owner, { percent: 10, round: "cent" }, true);
    expect((await db.priceBookItem.findMany({ orderBy: { name: "asc" } })).map((i) => i.priceCents)).toEqual([10450, 20790, 8690]);
    await expect(adjustPrices(owner, { percent: 0, round: "cent" }, true)).rejects.toThrow(/percent/);
  });
});
