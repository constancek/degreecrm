// Settings -> Job costing: a job's price with or without the sales tax the customer pays.

import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { setCostingIncludesTax } from "@/lib/services/costing-settings";
import { approveWithoutSignature, createQuote, saveQuoteItem } from "@/lib/services/quotes";
import { addExpense, jobCosts } from "@/lib/services/work";
import { makeUser, resetDb } from "./helpers";

// The e2e run shares this database: put Bulldog's settings back afterwards.
let saved: object = {};
beforeAll(async () => {
  saved = await db.company.findUniqueOrThrow({ where: { id: "bulldog" }, select: { quoteTaxBps: true, costingIncludesTax: true } });
});
beforeEach(resetDb);
afterAll(async () => {
  await db.company.update({ where: { id: "bulldog" }, data: saved });
  await db.$disconnect();
});

it("Bulldog counts tax in the price until the owner says otherwise", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const office = await makeUser("office", "f@x.test", ["bulldog"]);
  await db.company.update({ where: { id: "bulldog" }, data: { quoteTaxBps: 1000 } });
  const customer = await db.customer.create({ data: { name: "Sam Sample" } });
  const q = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Deck" });
  await saveQuoteItem(owner, q.id, null, { name: "Deck", description: "", qty: 1, unit: "ea", unitCents: 1_000_000, taxable: true, optional: false, textOnly: false, packageId: null });
  await approveWithoutSignature(owner, q.id, { signerName: "Sam Sample" });
  await addExpense(owner, q.jobId, { category: "other", amountCents: 600_000, date: "2026-12-01", vendor: "", note: "" });

  let c = await jobCosts(owner, q.jobId);
  expect([c.priceCents, c.profitCents, c.marginPercent]).toEqual([1_100_000, 500_000, 45]);

  await expect(setCostingIncludesTax(office, "bulldog", false)).rejects.toThrow(/Only the owner/);
  await setCostingIncludesTax(owner, "bulldog", false);
  c = await jobCosts(owner, q.jobId);
  expect([c.priceCents, c.profitCents, c.marginPercent]).toEqual([1_000_000, 400_000, 40]);
});
