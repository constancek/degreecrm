// Builder gaps from the DripJobs comparison: fixed-amount deposit and payments, Add Multiple from the product list,
// project address per proposal, item type and measurements.
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { measurementsText, quoteTotals } from "@/lib/quote-math";
import { addCatalogItems, createQuote, duplicateQuoteItem, saveCatalogItem, saveQuoteItem, saveQuoteSettings, setQuoteAddress } from "@/lib/services/quotes";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(async () => {
  await db.$disconnect();
});

const flags = { showSchedule: true, showSchedulePct: false, quantityOnly: false, hideTotal: false, hideTopDeposit: false, hideBottomDeposit: false, allowReject: true, allowChanges: true };
const item = (extra: object = {}) => ({ name: "Vanity", description: "", qty: 1, unit: "ea", unitCents: 100_000, taxable: true, optional: false, textOnly: false, packageId: null, ...extra });
const base = { taxRateBps: 0, depositBps: 3000, discountCents: 0, packages: [], items: [{ id: "a", qty: 1, unitCents: 1_000_000, taxable: false, optional: false, textOnly: false, packageId: null }] };

async function setup() {
  const owner = await makeUser("owner", "o@x.test");
  const customer = await db.customer.create({ data: { name: "Pat Sample" } });
  const q = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Hall bath" });
  return { owner, customer, q };
}

describe("fixed deposit and payments (math)", () => {
  it("a fixed deposit wins over the percent and never asks for more than the total", () => {
    const t = quoteTotals({ ...base, depositCents: 250_000, milestones: [] });
    expect(t.depositCents).toBe(250_000);
    expect(t.schedule[0]).toMatchObject({ label: "Deposit", percentBps: 2500 });
    expect(quoteTotals({ ...base, depositCents: 9_000_000, milestones: [] }).depositCents).toBe(1_000_000);
  });

  it("fixed payments come out of what's left; the rest is the remaining balance", () => {
    const t = quoteTotals({ ...base, depositBps: 1000, milestones: [{ label: "Rough-in", percentBps: 0, cents: 300_000 }, { label: "Tile", percentBps: 2000 }, { label: "Big", percentBps: 0, cents: 9_000_000 }] });
    expect(t.schedule.map((s) => s.cents)).toEqual([100_000, 300_000, 200_000, 400_000, 0]);
    expect(t.schedule.reduce((s, x) => s + x.cents, 0)).toBe(1_000_000);
  });
});

describe("builder", () => {
  it("saves a fixed deposit and fixed payment; only percent items count toward 100%", async () => {
    const { owner, q } = await setup();
    await saveQuoteSettings(owner, q.id, { depositBps: 0, depositCents: 50_000, taxRateBps: 0, milestones: [{ label: "Tile", percentBps: 0, cents: 20_000 }, { label: "Paint", percentBps: 9000 }], flags });
    const row = await db.quote.findUniqueOrThrow({ where: { id: q.id }, include: { milestones: { orderBy: { sortOrder: "asc" } } } });
    expect(row.depositCents).toBe(50_000);
    expect(row.milestones.map((m) => [m.label, m.cents])).toEqual([["Tile", 20_000], ["Paint", null]]);
    await expect(saveQuoteSettings(owner, q.id, { depositBps: 2000, depositCents: null, taxRateBps: 0, milestones: [{ label: "Paint", percentBps: 9000 }], flags })).rejects.toThrow(/more than 100%/);
    await expect(saveQuoteSettings(owner, q.id, { depositBps: 0, taxRateBps: 0, milestones: [{ label: "Empty", percentBps: 0 }], flags })).rejects.toThrow(/percent or an amount/);
  });

  it("Add Multiple puts several products on at once with their own quantities", async () => {
    const { owner, q } = await setup();
    await saveCatalogItem(owner, "bulldog", null, { name: "Tile", description: "Porcelain", unit: "sqft", unitCents: 1_200, taxable: true, active: true, kind: "product" });
    await saveCatalogItem(owner, "bulldog", null, { name: "Demo", description: "", unit: "ea", unitCents: 80_000, taxable: false, active: true, kind: "service" });
    const cat = await db.catalogItem.findMany({ where: { companyId: "bulldog" }, orderBy: { name: "asc" } });
    await addCatalogItems(owner, q.id, { picks: cat.map((c, n) => ({ catalogId: c.id, qty: n === 0 ? 1 : 120 })), packageId: null, optional: false });
    const items = await db.quoteItem.findMany({ where: { quoteId: q.id }, orderBy: { sortOrder: "asc" } });
    expect(items.map((i) => [i.name, i.qty, i.unit, i.unitCents, i.kind])).toEqual([["Demo", 1, "ea", 80_000, "service"], ["Tile", 120, "sqft", 1_200, "product"]]);

    const other = await db.catalogItem.create({ data: { companyId: "degree", name: "Not ours", description: "", unit: "ea", unitCents: 1, taxable: false } });
    await expect(addCatalogItems(owner, q.id, { picks: [{ catalogId: other.id, qty: 1 }], packageId: null, optional: false })).rejects.toThrow(/isn't in this company's list/);
    await expect(addCatalogItems(owner, q.id, { picks: [], packageId: null, optional: false })).rejects.toThrow(/Pick at least one/);
  });

  it("keeps an item's type and measurements, and Duplicate copies them", async () => {
    const { owner, q } = await setup();
    await saveQuoteItem(owner, q.id, null, item({ name: "Stairs", kind: "product", measurements: { length: 12, rise: 7.5, run: 0 } }));
    const first = await db.quoteItem.findFirstOrThrow({ where: { quoteId: q.id } });
    expect(first.kind).toBe("product");
    expect(first.measurements).toEqual({ length: 12, rise: 7.5 });
    expect(measurementsText(first.measurements as never)).toBe("Length 12 · Rise 7.5");
    await duplicateQuoteItem(owner, q.id, first.id);
    const copy = await db.quoteItem.findFirstOrThrow({ where: { quoteId: q.id, id: { not: first.id } } });
    expect([copy.kind, copy.measurements]).toEqual(["product", { length: 12, rise: 7.5 }]);
  });

  it("the project address can be another of the customer's addresses or a new one, never someone else's", async () => {
    const { owner, customer, q } = await setup();
    await setQuoteAddress(owner, q.id, { street: "77 Second St", city: "Mason", state: "oh", zip: "45040" });
    const row = await db.quote.findUniqueOrThrow({ where: { id: q.id }, include: { property: true } });
    expect(row.property).toMatchObject({ customerId: customer.id, street: "77 Second St", state: "OH" });

    const stranger = await db.customer.create({ data: { name: "Someone Else", properties: { create: { street: "1 Other Rd", city: "Mason", state: "OH" } } }, include: { properties: true } });
    await expect(setQuoteAddress(owner, q.id, { propertyId: stranger.properties[0]!.id })).rejects.toThrow(/this customer's addresses/);

    await setQuoteAddress(owner, q.id, { propertyId: null });
    expect((await db.quote.findUniqueOrThrow({ where: { id: q.id } })).propertyId).toBeNull();
  });
});
