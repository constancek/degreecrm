import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMemoryBlobStore, setBlobStore } from "@/lib/integrations/blob";
import { changeOrderTotals } from "@/lib/quote-math";
import {
  acceptChangeOrder,
  acceptChangeOrderWithoutSignature,
  addDeclinedOption,
  cancelChangeOrder,
  changeOrderByToken,
  clientChangeOrder,
  createChangeOrder,
  deleteChangeOrder,
  deleteChangeOrderItem,
  draftChangeOrderInvoice,
  getChangeOrder,
  listChangeOrders,
  markChangeOrderSent,
  saveChangeOrderItem,
  saveChangeOrderMeta,
} from "@/lib/services/change-orders";
import { approveWithoutSignature, createQuote, saveQuoteItem } from "@/lib/services/quotes";
import { makeUser, resetDb } from "./helpers";
import { createMockEmailClient, setEmailClient } from "@/lib/integrations/email";
import { setPdfRenderer } from "@/lib/pdf";
import { emailApprovalInvoice } from "@/lib/services/outbound";

setPdfRenderer(async () => Buffer.from("%PDF-1.4"));

beforeAll(() => setBlobStore(createMemoryBlobStore()));
beforeEach(resetDb);
afterAll(async () => {
  setBlobStore(null);
  await db.$disconnect();
});

const line = (extra: object = {}) => ({ name: "Pantry cabinet", description: "", qty: 1, unit: "ea", unitCents: 48_900, taxable: true, ...extra });
const quoteItem = (extra: object = {}) => ({ name: "Cabinets", description: "", qty: 1, unit: "ea", unitCents: 1_729_000, taxable: true, optional: false, textOnly: false, packageId: null, ...extra });

async function approvedJob() {
  const owner = await makeUser("owner", "o@x.test");
  const customer = await db.customer.create({ data: { name: "Jay Sample", phone: "+15135550188" } });
  const q = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Kitchen" });
  await db.quote.update({ where: { id: q.id }, data: { taxRateBps: 675, depositBps: 0 } });
  await saveQuoteItem(owner, q.id, null, quoteItem());
  await saveQuoteItem(owner, q.id, null, quoteItem({ name: "Spice rack", unitCents: 30_000, optional: true }));
  await approveWithoutSignature(owner, q.id, { signerName: "Jay Sample", optionIds: [] });
  return { owner, q: await db.quote.findUniqueOrThrow({ where: { id: q.id }, include: { items: true } }) };
}

describe("change orders", () => {
  it("adds up lines, credits and tax", () => {
    expect(changeOrderTotals([{ qty: 1, unitCents: 198_720, taxable: true }, { qty: 1, unitCents: -30_000, taxable: false }], 675)).toEqual({ subtotalCents: 168_720, taxCents: 13_414, totalCents: 182_134 });
  });

  it("goes from pending to sent to signed, and raises the job total", async () => {
    const { owner, q } = await approvedJob();
    const before = (await db.job.findUniqueOrThrow({ where: { id: q.jobId } })).totalCents;
    expect(before).toBe(1_845_708); // 17,290 + 6.75%

    const co = await createChangeOrder(owner, q.id, { title: "Waterfall edge" });
    expect(co.number).toMatch(/^BRG-CO-\d+$/);
    expect(co.taxRateBps).toBe(675); // from the proposal
    await expect(markChangeOrderSent(owner, co.id)).rejects.toThrow(/at least one line/);
    await saveChangeOrderItem(owner, co.id, null, line({ name: "Waterfall countertop", unitCents: 198_720 }));
    await saveChangeOrderItem(owner, co.id, null, line({ name: "Promo", unitCents: -10_000, taxable: false }));
    await saveChangeOrderMeta(owner, co.id, { title: "Waterfall edge", note: "Customer asked for a waterfall on the island", taxRateBps: 675 });
    expect(await changeOrderByToken(co.token)).toBeNull(); // pending: the link doesn't open yet
    const { link } = await markChangeOrderSent(owner, co.id);
    expect(link).toContain(`/co/${co.token}`);

    const open = (await changeOrderByToken(co.token))!;
    const client = await clientChangeOrder(open);
    expect(client).toMatchObject({ number: co.number, note: "Customer asked for a waterfall on the island", contractBeforeCents: 1_845_708, totals: { subtotalCents: 188_720, taxCents: 13_414, totalCents: 202_134 } });

    await acceptChangeOrder(co.token, { name: "Jay Sample", email: "jay@example.com", esignConsent: true, signature: { type: "typed", text: "Jay Sample" } }, { ip: "203.0.113.9", userAgent: "test" });
    const done = await getChangeOrder(owner, co.id);
    expect(done).toMatchObject({ status: "accepted", acceptedTotalCents: 202_134, signatureMethod: "typed", signerIp: "203.0.113.9" });
    expect(done.contentHash).toMatch(/^[0-9a-f]{64}$/);
    expect((await db.job.findUniqueOrThrow({ where: { id: q.jobId } })).totalCents).toBe(1_845_708 + 202_134);
    // Locked once accepted.
    await expect(saveChangeOrderItem(owner, co.id, null, line())).rejects.toThrow(/accepted/);
    await expect(cancelChangeOrder(owner, co.id)).rejects.toThrow(/can't be cancelled/);
    await expect(acceptChangeOrder(co.token, { name: "Jay", esignConsent: true, signature: { type: "typed", text: "Jay" } }, { ip: null, userAgent: null })).rejects.toThrow(/already approved/);

    // Accepting made its invoice (lines + tax), once, already sent so payments can go on it.
    const inv = await db.invoice.findUniqueOrThrow({ where: { id: done.invoiceId! }, include: { items: true } });
    expect(inv).toMatchObject({ status: "sent", taxCents: 13_414, createdByName: "Change order approval" });
    expect(inv.sentAt).not.toBeNull();
    expect(inv.items.map((i) => i.unitCents)).toEqual([198_720, -10_000]);
    await expect(draftChangeOrderInvoice(owner, co.id)).rejects.toThrow(/already has an invoice/);
    expect(await listChangeOrders(owner, { companyId: "bulldog", filter: "accepted" })).toHaveLength(1);
  });

  it("emails the approval's invoice to the customer, or says in the job's history why it couldn't", async () => {
    const { owner, q } = await approvedJob();
    const co = await createChangeOrder(owner, q.id, { title: "Pantry" });
    await saveChangeOrderItem(owner, co.id, null, line());
    const r = await acceptChangeOrderWithoutSignature(owner, co.id, { signerName: "Jay Sample" });
    expect(r.invoiceId).toBeTruthy();
    const mail = createMockEmailClient();
    mail.sent.length = 0;
    setEmailClient(mail);
    try {
      // No email address on the customer: not sent, and the office is told.
      expect(await emailApprovalInvoice(r.invoiceId!)).toMatch(/no email address/);
      expect(await db.activity.count({ where: { jobId: q.jobId, type: "invoice_not_emailed" } })).toBe(1);
      // With an address and a sender (Bulldog is in test mode, so only a test address gets it): emailed, with its PDF.
      await db.customer.update({ where: { id: (await db.job.findUniqueOrThrow({ where: { id: q.jobId } })).customerId! }, data: { email: "jay@example.test" } });
      await db.company.update({ where: { id: "bulldog" }, data: { emailFrom: "office@bulldog.test", testEmails: ["jay@example.test"] } });
      expect(await emailApprovalInvoice(r.invoiceId!)).toBeNull();
      expect(mail.sent).toHaveLength(1);
      expect(mail.sent[0]).toMatchObject({ to: "jay@example.test" });
      expect(mail.sent[0]!.attachments?.[0]?.filename).toMatch(/^Invoice BRG-INV-/);
      expect(await db.outboundMessage.count({ where: { kind: "invoice", recordId: r.invoiceId!, status: "sent" } })).toBe(1);
    } finally {
      setEmailClient(null);
      await db.company.update({ where: { id: "bulldog" }, data: { emailFrom: "", testEmails: [] } });
    }
  });

  it("only for approved proposals; add-ons the customer passed on go on a pending change order", async () => {
    const { owner, q } = await approvedJob();
    const draft = await createQuote(owner, "bulldog", { jobId: q.jobId });
    await expect(createChangeOrder(owner, draft.id)).rejects.toThrow(/approved proposals/);

    const spice = q.items.find((i) => i.name === "Spice rack")!;
    const a = await addDeclinedOption(owner, q.id, spice.id);
    const b = await addDeclinedOption(owner, q.id, spice.id);
    expect(b.id).toBe(a.id); // the same pending change order
    const co = await getChangeOrder(owner, a.id);
    expect(co.items.map((i) => [i.name, i.unitCents])).toEqual([["Spice rack", 30_000], ["Spice rack", 30_000]]);
    await deleteChangeOrderItem(owner, co.id, co.items[1]!.id);

    // The office marks it accepted (the customer said yes on site); then it can't be deleted.
    await acceptChangeOrderWithoutSignature(owner, co.id, { signerName: "Jay Sample", note: "OK'd in person" });
    expect(await getChangeOrder(owner, co.id)).toMatchObject({ status: "accepted", signatureMethod: "staff", acceptedTotalCents: 32_025 });
    await expect(deleteChangeOrder(owner, co.id)).rejects.toThrow(/Only a pending/);

    // Another one can be cancelled; a pending one deleted.
    const c2 = await createChangeOrder(owner, q.id);
    await saveChangeOrderItem(owner, c2.id, null, line());
    await markChangeOrderSent(owner, c2.id);
    await cancelChangeOrder(owner, c2.id);
    expect(await changeOrderByToken(c2.token)).toMatchObject({ status: "cancelled" });
    const c3 = await createChangeOrder(owner, q.id);
    await deleteChangeOrder(owner, c3.id);
    expect(await db.changeOrder.count()).toBe(2);
  });

  it("stays inside the company", async () => {
    const { q } = await approvedJob();
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    await expect(createChangeOrder(degreeOnly, q.id)).rejects.toThrow(/not found/);
    await expect(listChangeOrders(degreeOnly, { companyId: "bulldog", filter: "all" })).rejects.toThrow(/Not your company/);
  });
});
