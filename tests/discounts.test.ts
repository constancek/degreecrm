// Saved discounts (Settings -> Discounts) and percent discounts on Bulldog proposals.

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { quoteTotals } from "@/lib/quote-math";
import { listDiscounts, saveDiscount, setDiscountActive } from "@/lib/services/discounts";
import { createQuote, duplicateQuote, getQuote, saveQuoteItem, setQuoteDiscount } from "@/lib/services/quotes";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const item = (extra: object = {}) => ({ name: "Vanity", description: "", qty: 1, unit: "ea", unitCents: 100_000, taxable: true, optional: false, textOnly: false, packageId: null, ...extra });

it("a percent comes off the subtotal of what's picked, before tax", () => {
  const q = { taxRateBps: 1000, depositBps: 5000, discountCents: 99_999, discountBps: 1000, milestones: [], packages: [], items: [{ id: "a", packageId: null, qty: 1, unitCents: 100_000, taxable: true, optional: false, textOnly: false }, { id: "b", packageId: null, qty: 1, unitCents: 50_000, taxable: true, optional: true, textOnly: false }] };
  expect(quoteTotals(q)).toMatchObject({ subtotalCents: 100_000, discountCents: 10_000, taxCents: 9_000, totalCents: 99_000 });
  expect(quoteTotals(q, { optionIds: ["b"] })).toMatchObject({ subtotalCents: 150_000, discountCents: 15_000, totalCents: 148_500 });
  // Without a percent the dollar amount applies, capped at the subtotal.
  expect(quoteTotals({ ...q, discountBps: 0, discountCents: 500_000 })).toMatchObject({ discountCents: 100_000, totalCents: 0 });
});

it("the owner saves discounts; a proposal copies one; changing it later leaves the proposal alone", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const office = await makeUser("office", "f@x.test", ["bulldog"]);
  await expect(saveDiscount(office, "bulldog", null, { name: "X", percentBps: 500, amountCents: null })).rejects.toThrow(/Only the owner/);
  await expect(saveDiscount(owner, "bulldog", null, { name: "X", percentBps: 500, amountCents: 1_000 })).rejects.toThrow(/not both/);
  const vet = await saveDiscount(owner, "bulldog", null, { name: "Veteran", percentBps: 1000, amountCents: null });
  const winter = await saveDiscount(owner, "bulldog", null, { name: "Winter", percentBps: null, amountCents: 25_000 });
  await expect(saveDiscount(owner, "bulldog", null, { name: "veteran", percentBps: 500, amountCents: null })).rejects.toThrow(/already a discount/);

  const customer = await db.customer.create({ data: { name: "Sam Sample" } });
  const q = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Deck" });
  await saveQuoteItem(office, q.id, null, item({ unitCents: 400_000 }));
  await setQuoteDiscount(office, q.id, { discountId: vet.id, discountLabel: "" });
  let v = await getQuote(owner, q.id);
  expect([v.discountLabel, v.discountBps, v.discountCents, v.totals.discountCents]).toEqual(["Veteran", 1000, 0, 40_000]);
  // A percent follows later changes to the proposal.
  await saveQuoteItem(office, q.id, null, item({ name: "Railing", unitCents: 100_000 }));
  expect((await getQuote(owner, q.id)).totals.discountCents).toBe(50_000);

  await saveDiscount(owner, "bulldog", vet.id, { name: "Veteran", percentBps: 2000, amountCents: null });
  expect((await getQuote(owner, q.id)).discountBps).toBe(1000);
  const copy = await duplicateQuote(owner, q.id);
  expect((await getQuote(owner, copy.id)).discountBps).toBe(1000);

  await setQuoteDiscount(office, q.id, { discountId: winter.id, discountLabel: "Holiday deal" });
  v = await getQuote(owner, q.id);
  expect([v.discountLabel, v.discountBps, v.totals.discountCents]).toEqual(["Holiday deal", 0, 25_000]);
  await expect(setQuoteDiscount(office, q.id, { discountCents: 100, discountBps: 100, discountLabel: "" })).rejects.toThrow(/not both/);
  await setQuoteDiscount(office, q.id, { discountLabel: "" });
  expect((await getQuote(owner, q.id)).totals.discountCents).toBe(0);

  await setDiscountActive(owner, "bulldog", winter.id, false);
  expect((await listDiscounts(owner, "bulldog")).map((d) => d.name)).toEqual(["Veteran"]);
  await expect(setQuoteDiscount(office, q.id, { discountId: winter.id, discountLabel: "" })).rejects.toThrow(/not found/);
});
