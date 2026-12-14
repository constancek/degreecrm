// Terms on Bulldog proposals: Settings -> Proposals for every proposal, or terms written for one proposal.

import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createQuote, duplicateQuote, getQuote, markQuoteSent, saveQuoteItem, setQuoteTerms } from "@/lib/services/quotes";
import { makeUser, resetDb } from "./helpers";

// The e2e run shares this database: put Bulldog's settings back afterwards.
let saved: object = {};
beforeAll(async () => {
  saved = await db.company.findUniqueOrThrow({ where: { id: "bulldog" }, select: { quoteTerms: true } });
});
beforeEach(resetDb);
afterAll(async () => {
  await db.company.update({ where: { id: "bulldog" }, data: saved });
  await db.$disconnect();
});

const item = { name: "Vanity", description: "", qty: 1, unit: "ea", unitCents: 100_000, taxable: true, optional: false, textOnly: false, packageId: null };

it("a proposal uses the Settings terms unless it has its own, and keeps its own when sent", async () => {
  const owner = await makeUser("owner", "o@x.test");
  await db.company.update({ where: { id: "bulldog" }, data: { quoteTerms: "Company terms v1" } });
  const customer = await db.customer.create({ data: { name: "Sam Sample" } });

  const plain = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Deck" });
  await saveQuoteItem(owner, plain.id, null, item);
  const own = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Bath" });
  await saveQuoteItem(owner, own.id, null, item);

  expect((await getQuote(owner, plain.id)).effectiveTerms).toBe("Company terms v1");
  await expect(setQuoteTerms(owner, own.id, { terms: "  " })).rejects.toThrow(/Write the terms/);
  await setQuoteTerms(owner, own.id, { terms: "Bath terms only" });
  expect(await getQuote(owner, own.id)).toMatchObject({ effectiveTerms: "Bath terms only", customTerms: true });

  // Settings change: the plain draft follows, the custom one doesn't.
  await db.company.update({ where: { id: "bulldog" }, data: { quoteTerms: "Company terms v2" } });
  expect((await getQuote(owner, plain.id)).effectiveTerms).toBe("Company terms v2");
  expect((await getQuote(owner, own.id)).effectiveTerms).toBe("Bath terms only");

  await markQuoteSent(owner, plain.id);
  await markQuoteSent(owner, own.id);
  expect((await db.quote.findUniqueOrThrow({ where: { id: plain.id } })).terms).toBe("Company terms v2");
  expect((await db.quote.findUniqueOrThrow({ where: { id: own.id } })).terms).toBe("Bath terms only");

  // A copy keeps the proposal's own terms.
  const copy = await duplicateQuote(owner, own.id);
  expect(await getQuote(owner, copy.id)).toMatchObject({ effectiveTerms: "Bath terms only", customTerms: true });

  // Back to the Settings terms.
  await setQuoteTerms(owner, own.id, { terms: null });
  expect(await getQuote(owner, own.id)).toMatchObject({ effectiveTerms: "Company terms v2", customTerms: false });
  await setQuoteTerms(owner, copy.id, { terms: null });
  await db.company.update({ where: { id: "bulldog" }, data: { quoteTerms: "Company terms v3" } });
  expect((await getQuote(owner, copy.id)).effectiveTerms).toBe("Company terms v3");
});
