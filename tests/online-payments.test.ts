// Phase 3: online payments (Stripe Checkout, test mode): settings, fees, invoice Pay, Approve & Pay, webhook.
import { createHmac } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { setEmailClient, type EmailInput } from "@/lib/integrations/email";
import { createMockStripeClient, getStripeClient, setStripeClient, verifyStripeWebhook } from "@/lib/integrations/stripe";
import { feeFor, paymentSettingsOf, payOptionsSchema } from "@/lib/payment-options";
import { setPdfRenderer } from "@/lib/pdf";
import { createInvoice, getInvoice, markSent, saveInvoice } from "@/lib/services/invoices";
import { depositChoices, financingList, handleStripeEvent, openFinancing, payChoices, quoteFinancing, refundPayment, savePaymentSettings, setPayOptions, startDepositCheckout, startInvoiceCheckout, syncCheckout } from "@/lib/services/online-payments";
import { monthlyPayment } from "@/lib/payment-options";
import { handleFinancingEmail } from "@/lib/services/financing";
import { deleteInvoicePayment } from "@/lib/services/invoices";
import { acceptQuote, createQuote, markQuoteSent, saveQuoteItem } from "@/lib/services/quotes";
import { createRemodelJob } from "@/lib/services/remodel-jobs";
import { makeUser, resetDb } from "./helpers";

const sentEmails: EmailInput[] = [];
const stripe = createMockStripeClient();

beforeEach(async () => {
  await resetDb();
  sentEmails.length = 0;
  stripe.sessions.clear();
  stripe.refunds.length = 0;
  setEmailClient({ async send(i) { sentEmails.push(i); return { id: "e" }; } });
  setStripeClient(stripe);
  setPdfRenderer(async () => Buffer.from("%PDF-test"));
});
afterAll(async () => {
  setEmailClient(null);
  setStripeClient(null);
  setPdfRenderer(null);
  await db.$disconnect();
});

const opts = (o: object = {}) => payOptionsSchema.parse(o);
const settings = (o: object = {}) => ({ cardOn: true, cardFeeBps: 310, achOn: true, achFeeBps: 110, achFeeMaxCents: 500, altOn: true, altLabel: "Pay with Other", altQuoteText: "", financingText: "", deposit: opts({ card: true, ach: true }), invoice: opts({ card: true, ach: true }), ...o });

async function billed() {
  const owner = await makeUser("owner", "owner@x.test");
  await db.company.update({ where: { id: "bulldog" }, data: { emailFrom: "Bulldog <hello@bulldog.test>", sendMode: "live", payInstructions: "Checks to Bulldog" } });
  await savePaymentSettings(owner, "bulldog", settings());
  const job = await createRemodelJob(owner, "bulldog", { title: "Deck", customerName: "Pat Doe", customerPhone: "", customerEmail: "pat@customer.test", street: "", city: "", state: "", zip: "", status: "in_progress", contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" });
  const inv = await createInvoice(owner, job.id);
  await saveInvoice(owner, inv.id, { title: "Deck", issuedOn: "2026-12-01", dueOn: "2026-12-08", taxCents: 0, notes: "", items: [{ description: "Deck boards", qty: 1, unitCents: 1_000_000 }] }, inv.version);
  await markSent(owner, inv.id);
  return { owner, inv: await getInvoice(owner, inv.id) };
}

describe("fees and settings", () => {
  it("card is a percent; ACH is a percent with a cap; a record can waive either", () => {
    const s = paymentSettingsOf(settings());
    expect(feeFor("card", 1_000_000, s, opts())).toBe(31_000);
    expect(feeFor("ach", 10_000, s, opts())).toBe(110);
    expect(feeFor("ach", 1_000_000, s, opts())).toBe(500);
    expect(feeFor("card", 1_000_000, s, opts({ waiveCardFee: true }))).toBe(0);
    expect(paymentSettingsOf({ cardFeeBps: "junk" }).cardFeeBps).toBe(0);
  });

  it("only the owner changes them, within limits; only for Bulldog", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const office = await makeUser("office", "f@x.test", ["bulldog"]);
    await expect(savePaymentSettings(office, "bulldog", settings())).rejects.toThrow(/owner/);
    await expect(savePaymentSettings(owner, "bulldog", settings({ cardFeeBps: 1500 }))).rejects.toThrow(/up to 10%/);
    await expect(savePaymentSettings(owner, "degree", settings())).rejects.toThrow(/Bulldog/);
  });

  it("a live key is refused unless live payments are allowed", () => {
    setStripeClient(null);
    const before = { ...process.env };
    process.env.STRIPE_SECRET_KEY = "sk_live_example";
    delete process.env.STRIPE_ALLOW_LIVE;
    expect(getStripeClient()).toBeNull();
    process.env.STRIPE_SECRET_KEY = "sk_test_example";
    expect(getStripeClient()?.mode).toBe("test");
    process.env = before;
  });
});

describe("paying an invoice online", () => {
  it("offers what Settings and the invoice allow, then records the card payment exactly once with its fee and a receipt", async () => {
    const { owner, inv } = await billed();
    const c = await payChoices(inv, "invoice");
    expect(c.methods.map((m) => [m.method, m.feeCents])).toEqual([["card", 31_000], ["ach", 500]]);
    expect(c.alt).toEqual({ label: "Pay with Other", text: "Checks to Bulldog" });

    await setPayOptions(owner, { invoiceId: inv.id }, opts({ card: true, ach: false }));
    await expect(startInvoiceCheckout(inv.token, { method: "ach", amount: "" })).rejects.toThrow(/isn't offered/);
    await expect(startInvoiceCheckout(inv.token, { method: "card", amount: "20000" })).rejects.toThrow(/most you can pay/);
    const url = await startInvoiceCheckout(inv.token, { method: "card", amount: "4000" });
    const id = url.split("/").pop()!;
    expect(stripe.sessions.get(id)!.amountTotal).toBe(400_000 + 12_400);

    expect((await syncCheckout(id))!.status).toBe("open"); // not paid yet
    stripe.complete(id);
    expect((await syncCheckout(id))!.status).toBe("paid");
    expect((await syncCheckout(id))!.status).toBe("paid");
    const after = await getInvoice(owner, inv.id);
    expect(after.payments).toHaveLength(1);
    expect(after.payments[0]).toMatchObject({ amountCents: 400_000, feeCents: 12_400, method: "card" });
    expect(after.balanceCents).toBe(600_000);
    expect(sentEmails.find((e) => e.to === "pat@customer.test")?.text).toContain("Thank you for your payment of $4,000.00");
  });

  it("a bank payment waits until it clears; a failed one records nothing", async () => {
    const { owner, inv } = await billed();
    const url = await startInvoiceCheckout(inv.token, { method: "ach", amount: "" });
    const id = url.split("/").pop()!;
    stripe.complete(id, "processing");
    expect((await syncCheckout(id))!.status).toBe("processing");
    expect((await getInvoice(owner, inv.id)).payments).toHaveLength(0);
    stripe.complete(id, "paid");
    await handleStripeEvent({ type: "checkout.session.async_payment_succeeded", data: { object: { id } } });
    expect((await getInvoice(owner, inv.id)).state).toBe("paid");

    const { inv: inv2 } = await (async () => {
      const i = await createInvoice(owner, inv.jobId);
      await saveInvoice(owner, i.id, { title: "More", issuedOn: "2026-12-01", dueOn: "2026-12-08", taxCents: 0, notes: "", items: [{ description: "Rail", qty: 1, unitCents: 50_000 }] }, i.version);
      await markSent(owner, i.id);
      return { inv: await getInvoice(owner, i.id) };
    })();
    const id2 = (await startInvoiceCheckout(inv2.token, { method: "ach", amount: "" })).split("/").pop()!;
    stripe.complete(id2, "processing");
    await syncCheckout(id2);
    await handleStripeEvent({ type: "checkout.session.async_payment_failed", data: { object: { id: id2 } } });
    expect((await db.paymentCheckout.findUniqueOrThrow({ where: { sessionId: id2 } })).status).toBe("failed");
    expect((await getInvoice(owner, inv2.id)).payments).toHaveLength(0);
  });

  it("with no payment provider there are no Pay buttons, only the instructions", async () => {
    const { inv } = await billed();
    setStripeClient(null);
    const c = await payChoices(inv, "invoice");
    expect(c.methods).toEqual([]);
    expect(c.alt?.text).toBe("Checks to Bulldog");
    await expect(startInvoiceCheckout(inv.token, { method: "card", amount: "" })).rejects.toThrow(/isn't available/);
  });
});

describe("Approve & Pay", () => {
  it("after approving, the customer pays the deposit; its invoice opens and is paid", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    await savePaymentSettings(owner, "bulldog", settings({ deposit: opts({ card: true, waiveCardFee: true }) }));
    const customer = await db.customer.create({ data: { name: "Pat Sample", email: "pat@customer.test" } });
    const q = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Bath" });
    await saveQuoteItem(owner, q.id, null, { name: "Tile", description: "", qty: 1, unit: "ea", unitCents: 1_000_000, taxable: false, optional: false, textOnly: false, packageId: null });
    await db.quote.update({ where: { id: q.id }, data: { depositBps: 3000, taxRateBps: 0 } });
    await markQuoteSent(owner, q.id);
    await acceptQuote(q.token, { name: "Pat Sample", termsAccepted: true, esignConsent: true, signature: { type: "typed", text: "Pat Sample" } }, { ip: null, userAgent: null });

    const d = await depositChoices(q.id);
    expect(d!.choices!.balanceCents).toBe(300_000);
    expect(d!.choices!.methods.map((m) => [m.method, m.feeCents])).toEqual([["card", 0]]);
    const id = (await startDepositCheckout(q.token, { method: "card", amount: "" })).split("/").pop()!;
    const deposit = await db.invoice.findFirstOrThrow({ where: { quoteId: q.id } });
    expect(deposit.status).toBe("sent");
    stripe.complete(id);
    await syncCheckout(id);
    expect((await getInvoice(owner, deposit.id)).state).toBe("paid");
    expect((await depositChoices(q.id))!.choices).toBeNull();
  });
});

describe("webhook signatures", () => {
  it("accepts Stripe's signature and refuses a wrong or stale one", () => {
    const body = JSON.stringify({ type: "checkout.session.completed", data: { object: { id: "cs_test_1" } } });
    const t = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", "whsec_x").update(`${t}.${body}`).digest("hex");
    expect(verifyStripeWebhook(body, `t=${t},v1=${sig}`, "whsec_x")?.type).toBe("checkout.session.completed");
    expect(verifyStripeWebhook(body, `t=${t},v1=${"0".repeat(64)}`, "whsec_x")).toBeNull();
    expect(verifyStripeWebhook(body, `t=${t - 600},v1=${sig}`, "whsec_x")).toBeNull();
    expect(verifyStripeWebhook(body, null, "whsec_x")).toBeNull();
  });
});

describe("refunds", () => {
  it("the owner refunds part of an online payment; it's owed again; it can't be removed or over-refunded", async () => {
    const { owner, inv } = await billed();
    const office = await makeUser("office", "f@x.test", ["bulldog"]);
    const id = (await startInvoiceCheckout(inv.token, { method: "card", amount: "1000" })).split("/").pop()!;
    stripe.complete(id);
    await syncCheckout(id);
    const p = (await getInvoice(owner, inv.id)).payments[0]!;
    await expect(refundPayment(office, p.id, 10_000)).rejects.toThrow(/owner/);
    await expect(deleteInvoicePayment(owner, p.id)).rejects.toThrow(/Refund it instead/);
    await refundPayment(owner, p.id, 25_000);
    expect(stripe.refunds).toEqual([{ paymentIntent: `pi_mock_${id}`, amountCents: 25_000 }]);
    expect((await getInvoice(owner, inv.id)).balanceCents).toBe(1_000_000 - 100_000 + 25_000);
    await expect(refundPayment(owner, p.id, 80_000)).rejects.toThrow(/At most \$750.00/);
  });
});

describe("financing (Acorn)", () => {
  it("estimates a monthly payment the standard way", () => {
    expect(monthlyPayment(1_200_000, 0, 12)).toBe(100_000);
    expect(monthlyPayment(1_000_000, 999, 120)).toBe(13_210); // $10,000 at 9.99% for 10 years
  });

  it("shows on proposals when on, logs Check my rate, and lists Acorn's emails on the job", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    await expect(savePaymentSettings(owner, "bulldog", settings({ financingOn: true, acornLink: "" }))).rejects.toThrow(/Acorn link/);
    await expect(savePaymentSettings(owner, "bulldog", settings({ financingOn: true, acornLink: "https://acorn.example/apply", financingAprBps: 999, financingMonths: null }))).rejects.toThrow(/both/);
    await savePaymentSettings(owner, "bulldog", settings({ financingOn: true, acornLink: "https://acorn.example/apply", financingAprBps: 999, financingMonths: 120 }));
    const customer = await db.customer.create({ data: { name: "Lee Sample", email: "lee@customer.test" } });
    const q = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Kitchen" });
    await saveQuoteItem(owner, q.id, null, { name: "Cabinets", description: "", qty: 1, unit: "ea", unitCents: 1_000_000, taxable: false, optional: false, textOnly: false, packageId: null });
    await db.quote.update({ where: { id: q.id }, data: { taxRateBps: 0 } });
    const { getQuote } = await import("@/lib/services/quotes");
    expect(await quoteFinancing(await getQuote(owner, q.id))).toBeNull(); // draft: not shown
    await markQuoteSent(owner, q.id);
    const offer = await quoteFinancing(await getQuote(owner, q.id));
    expect(offer!.estimate).toEqual({ monthlyCents: 13_210, aprBps: 999, months: 120 });
    await setPayOptions(owner, { quoteId: q.id }, opts({ financing: false }));
    expect(await quoteFinancing(await getQuote(owner, q.id))).toBeNull();
    await setPayOptions(owner, { quoteId: q.id }, null);

    expect(await openFinancing(q.token)).toBe("https://acorn.example/apply");
    await openFinancing(q.token); // once an hour is enough
    expect(await db.activity.count({ where: { type: "financing_opened" } })).toBe(1);

    await handleFinancingEmail({ subject: "Approved", text: "Lee approved" }, async () => ({ isFinancingUpdate: true, status: "approved", customerName: "Lee Sample", customerEmail: "lee@customer.test", amountDollars: 10000, summary: "Approved for $10,000" }));
    const list = await financingList(owner, "bulldog");
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ status: "approved", amountDollars: 10000, updates: 1, customer: { name: "Lee Sample" } });
    expect(list[0]!.opened).not.toBeNull();
  });
});
