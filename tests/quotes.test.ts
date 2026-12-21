import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMemoryBlobStore, setBlobStore } from "@/lib/integrations/blob";
import { quoteTotals } from "@/lib/quote-math";
import { createDeal } from "@/lib/services/deals";
import {
  acceptQuote,
  approveWithoutSignature,
  archiveQuote,
  createDealQuote,
  createQuote,
  deleteQuote,
  deleteQuotePackage,
  duplicateQuote,
  getQuote,
  listQuoteTemplates,
  markQuoteSent,
  markQuoteViewed,
  quoteByToken,
  rejectQuote,
  requestQuoteChanges,
  saveAsTemplate,
  saveProposalSettings,
  saveQuoteItem,
  saveQuotePackage,
  saveQuoteSection,
  saveQuoteSettings,
  setQuoteDiscount,
} from "@/lib/services/quotes";
import { makeUser, resetDb } from "./helpers";

beforeAll(() => setBlobStore(createMemoryBlobStore()));
beforeEach(resetDb);
afterAll(async () => {
  setBlobStore(null);
  await db.company.update({ where: { id: "bulldog" }, data: { quoteTerms: "", quoteTaxBps: 0, quoteDepositBps: 5000, quoteExpiresDays: 30 } });
  await db.$disconnect();
});

const item = (extra: object = {}) => ({ name: "Vanity", description: "", qty: 1, unit: "ea", unitCents: 100_000, taxable: true, optional: false, textOnly: false, packageId: null, ...extra });
const lead = { title: "Hall bath", customerName: "Pat Sample", customerPhone: "(513) 555-0177", customerEmail: "", street: "9 Test Ln", city: "Mason", state: "OH", zip: "45040", source: "Google", stage: "estimate_scheduled" as const, valueCents: 0, notes: "" };
const sig = { name: "Pat Sample", termsAccepted: true as const, esignConsent: true as const, signature: { type: "typed" as const, text: "Pat Sample" } };

describe("proposal math", () => {
  const base = { taxRateBps: 675, depositBps: 5000, discountCents: 0, milestones: [] };
  it("adds lines, tax and the deposit like DripJobs", () => {
    const t = quoteTotals({ ...base, packages: [], items: [{ id: "a", packageId: null, qty: 1, unitCents: 847_239, taxable: true, optional: false, textOnly: false }] });
    expect(t).toMatchObject({ subtotalCents: 847_239, taxCents: 57_189, totalCents: 904_428, depositCents: 452_214, balanceCents: 452_214 });
  });
  it("counts the chosen package, typed package prices, ticked add-ons and the discount", () => {
    const q = {
      ...base,
      taxRateBps: 1000,
      discountCents: 10_000,
      milestones: [{ label: "Rough-in", percentBps: 2500 }],
      packages: [{ id: "good", priceCents: null, taxManual: true }, { id: "best", priceCents: 500_000, taxManual: false }],
      items: [
        { id: "common", packageId: null, qty: 2, unitCents: 50_000, taxable: true, optional: false, textOnly: false },
        { id: "g1", packageId: "good", qty: 1, unitCents: 200_000, taxable: true, optional: false, textOnly: false },
        { id: "b1", packageId: "best", qty: 1, unitCents: 999_999, taxable: true, optional: false, textOnly: false },
        { id: "opt", packageId: null, qty: 1, unitCents: 30_000, taxable: false, optional: true, textOnly: false },
        { id: "note", packageId: null, qty: 1, unitCents: 0, taxable: false, optional: false, textOnly: true },
      ],
    };
    expect(quoteTotals(q)).toMatchObject({ packageId: "good", subtotalCents: 300_000, discountCents: 10_000, taxCents: 29_000, totalCents: 319_000 });
    // Best has a typed price that replaces its lines, and it isn't taxed; the add-on is ticked.
    const best = quoteTotals(q, { packageId: "best", optionIds: ["opt", "nope"] });
    expect(best).toMatchObject({ subtotalCents: 630_000, optionsCents: 30_000, optionIds: ["opt"] });
    expect(best.taxCents).toBe(Math.round(((100_000 * 620_000) / 630_000) * 0.1));
    expect(best.schedule.map((s) => s.label)).toEqual(["Deposit", "Rough-in", "Remaining balance"]);
    expect(best.schedule.reduce((s, x) => s + x.cents, 0)).toBe(best.totalCents);
  });
});

describe("Bulldog proposals", () => {
  it("goes from the sales pipeline to an approved, scheduled job with a sent deposit invoice", async () => {
    const owner = await makeUser("owner", "o@x.test");
    await saveProposalSettings(owner, "bulldog", { quoteTerms: "1. Scope of work.", quoteTaxBps: 675, quoteDepositBps: 5000, quoteExpiresDays: 30 });
    const deal = await createDeal(owner, "bulldog", lead);
    const q0 = await createDealQuote(owner, deal.id);
    expect(q0.number).toMatch(/^BRG-P-\d+$/);
    expect((await db.deal.findUniqueOrThrow({ where: { id: deal.id } })).stage).toBe("in_draft");

    await saveQuoteItem(owner, q0.id, null, item({ name: "Window Replacement (8 windows)", description: "Scope of Work:\n1. Remove", unitCents: 847_239 }));
    await saveQuoteItem(owner, q0.id, null, item({ name: "Grab bar", unitCents: 15_000, optional: true }));
    await saveQuoteSection(owner, q0.id, null, { title: "Warranty", body: "Lifetime workmanship" });
    let q = await getQuote(owner, q0.id);
    expect(q.totals.totalCents).toBe(904_428);
    expect((await db.job.findUniqueOrThrow({ where: { id: q.jobId } })).totalCents).toBe(904_428); // the deal shows it

    // Drafts aren't visible to customers; sending opens the link and copies the terms.
    expect(await quoteByToken(q.token)).toBeNull();
    await markQuoteSent(owner, q.id);
    q = await getQuote(owner, q.id);
    expect(q).toMatchObject({ status: "sent", terms: "1. Scope of work." });
    expect((await db.deal.findUniqueOrThrow({ where: { id: deal.id } })).stage).toBe("proposal_sent");
    await markQuoteViewed(q.id);
    await markQuoteViewed(q.id);
    expect((await getQuote(owner, q.id)).viewCount).toBe(2);
    await requestQuoteChanges(q.token, "Can you add a grab bar?");

    // The customer ticks the add-on and signs.
    const grab = q.items.find((i) => i.optional)!;
    await acceptQuote(q.token, { ...sig, optionIds: [grab.id] }, { ip: "203.0.113.9", userAgent: "test" });
    q = await getQuote(owner, q.id);
    expect(q).toMatchObject({ status: "accepted", signerName: "Pat Sample", signatureMethod: "typed", acceptedOptionIds: [grab.id], signerIp: "203.0.113.9" });
    expect(q.totals.totalCents).toBe(920_440); // 8,622.39 + 6.75% tax
    expect(q.contentHash).toMatch(/^[0-9a-f]{64}$/);
    const job = await db.job.findUniqueOrThrow({ where: { id: q.jobId }, include: { invoices: { include: { items: true } } } });
    expect(job).toMatchObject({ status: "scheduled", totalCents: 920_440, depositCents: 460_220 });
    expect(job.invoices).toHaveLength(1);
    expect(job.invoices[0]).toMatchObject({ status: "sent", createdByName: "Proposal approval" });
    expect(job.invoices[0]!.sentAt).not.toBeNull();
    expect(job.invoices[0]!.items[0]).toMatchObject({ unitCents: 460_220 });
    expect((await db.deal.findUniqueOrThrow({ where: { id: deal.id } })).stage).toBe("won");
    const log = await db.activity.findMany({ where: { quoteId: q.id }, select: { type: true } });
    expect(log.map((a) => a.type)).toEqual(expect.arrayContaining(["quote_created", "quote_sent", "quote_viewed", "quote_change_request", "quote_accepted"]));

    // Approved proposals are locked.
    await expect(saveQuoteItem(owner, q.id, null, item())).rejects.toThrow(/approved/);
    await expect(acceptQuote(q.token, sig, { ip: null, userAgent: null })).rejects.toThrow(/already approved/);
    await expect(archiveQuote(owner, q.id)).rejects.toThrow(/stays on the job/);
  });

  it("packages: the customer must pick one; a declined proposal moves the deal", async () => {
    const office = await makeUser("office", "b@x.test", ["bulldog"]);
    const deal = await createDeal(office, "bulldog", lead);
    const q0 = await createDealQuote(office, deal.id);
    await saveQuotePackage(office, q0.id, null, { name: "Silver", description: "", priceCents: null, taxManual: true, hideNotIncluded: false });
    await saveQuotePackage(office, q0.id, null, { name: "Gold", description: "", priceCents: 1_200_000, taxManual: true, hideNotIncluded: false });
    let q = await getQuote(office, q0.id);
    const [silver, gold] = q.packages;
    await saveQuoteItem(office, q.id, null, item({ name: "Cabinets", unitCents: 800_000, packageId: silver!.id }));
    await markQuoteSent(office, q.id);
    await expect(acceptQuote(q.token, { ...sig, packageId: null }, { ip: null, userAgent: null })).rejects.toThrow(/Choose a package/);
    await expect(rejectQuote(q.token, "x")).rejects.toThrow(/Tell us why/);
    await rejectQuote(q.token, "Went with someone else");
    q = await getQuote(office, q.id);
    expect(q).toMatchObject({ status: "rejected", rejectReason: "Went with someone else" });
    expect((await db.deal.findUniqueOrThrow({ where: { id: deal.id } })).stage).toBe("rejected");

    // A copy is a fresh draft with the same packages; removing a package keeps its lines.
    const copy = await duplicateQuote(office, q.id);
    let c = await getQuote(office, copy.id);
    expect(c).toMatchObject({ status: "draft" });
    expect(c.packages.map((p) => p.name)).toEqual(["Silver", "Gold"]);
    expect(c.items[0]!.packageId).toBe(c.packages[0]!.id);
    await deleteQuotePackage(office, c.id, c.packages[0]!.id);
    c = await getQuote(office, c.id);
    expect(c.items[0]!.packageId).toBeNull();
    expect(gold!.priceCents).toBe(1_200_000);
  });

  it("the office can approve without a signature; templates carry everything over", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const customer = await db.customer.create({ data: { name: "Sam Sample" } });
    const q0 = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Deck" });
    await saveQuoteItem(owner, q0.id, null, item({ name: "Deck boards", unitCents: 500_000 }));
    await saveQuoteSettings(owner, q0.id, { depositBps: 3000, taxRateBps: 0, milestones: [{ label: "Framing", percentBps: 4000 }], flags: { showSchedule: true, showSchedulePct: false, quantityOnly: false, hideTotal: false, hideTopDeposit: false, hideBottomDeposit: false, allowReject: false, allowChanges: true } });
    await setQuoteDiscount(owner, q0.id, { discountCents: 50_000, discountLabel: "Winter special" });
    await expect(saveQuoteSettings(owner, q0.id, { depositBps: 7000, taxRateBps: 0, milestones: [{ label: "Framing", percentBps: 4000 }], flags: { showSchedule: true, showSchedulePct: false, quantityOnly: false, hideTotal: false, hideTopDeposit: false, hideBottomDeposit: false, allowReject: false, allowChanges: true } })).rejects.toThrow(/more than 100%/);
    const t = await saveAsTemplate(owner, q0.id, "Deck standard");
    const [listed] = await listQuoteTemplates(owner, "bulldog");
    expect(listed).toMatchObject({ name: "Deck standard", depositBps: 3000, lines: 1, totalCents: 500_000 });

    const q1 = await createQuote(owner, "bulldog", { customerId: customer.id, templateId: t.id });
    const from = await getQuote(owner, q1.id);
    expect(from).toMatchObject({ depositBps: 3000, showSchedule: true, allowReject: false });
    expect(from.items.map((i) => i.name)).toEqual(["Deck boards"]);
    expect(from.milestones.map((m) => m.label)).toEqual(["Framing"]);
    expect(from.jobId).not.toBe(q0.jobId);

    await approveWithoutSignature(owner, q0.id, { signerName: "Sam Sample", note: "Signed paper copy" });
    const done = await getQuote(owner, q0.id);
    expect(done).toMatchObject({ status: "accepted", signatureMethod: "staff", acceptedTotalCents: 450_000 });
    expect(await db.invoice.count({ where: { jobId: done.jobId } })).toBe(1);

    // Customers can't decline when it's turned off; drafts delete, others archive.
    await markQuoteSent(owner, q1.id);
    const sent = await getQuote(owner, q1.id);
    await expect(rejectQuote(sent.token, "Too much")).rejects.toThrow(/contact us/);
    await expect(deleteQuote(owner, q1.id)).rejects.toThrow(/Only drafts/);
    await archiveQuote(owner, q1.id);
    expect(await quoteByToken(sent.token)).toMatchObject({ status: "archived" });
    await expect(acceptQuote(sent.token, sig, { ip: null, userAgent: null })).rejects.toThrow(/no longer open/);
  });

  it("is Bulldog's only and private to people who work there", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    const customer = await db.customer.create({ data: { name: "Lee Sample" } });
    await expect(createQuote(owner, "degree", { customerId: customer.id })).rejects.toThrow(/remodeling company/);
    const q = await createQuote(owner, "bulldog", { customerId: customer.id });
    await expect(getQuote(degreeOnly, q.id)).rejects.toThrow(/not found/i);
    await expect(saveProposalSettings(degreeOnly, "bulldog", { quoteTerms: "", quoteTaxBps: 0, quoteDepositBps: 0, quoteExpiresDays: 0 })).rejects.toThrow(/owner/);
    await expect(markQuoteSent(owner, q.id)).rejects.toThrow(/at least one line/);
    // Expired proposals can't be approved.
    await saveQuoteItem(owner, q.id, null, item());
    await markQuoteSent(owner, q.id);
    await db.quote.update({ where: { id: q.id }, data: { expiresOn: "2020-01-01" } });
    await expect(acceptQuote((await getQuote(owner, q.id)).token, sig, { ip: null, userAgent: null })).rejects.toThrow(/expired/);
  });
});
