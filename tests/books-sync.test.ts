// Sending invoices and payments to Admin Kathy (the books).

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMockKathyClient, setKathyClient } from "@/lib/integrations/kathy";
import { booksHour, booksStatus, refreshJobCosts, removeKathyKey, saveKathyKey, salesFor, sendBooksNow, syncBooks } from "@/lib/services/books-sync";
import { addExpense, jobCosts } from "@/lib/services/work";
import { applyAdjustment, createInvoice, markSent, recordInvoicePayment, saveInvoice, voidInvoice, deleteInvoicePayment } from "@/lib/services/invoices";
import { createRemodelJob } from "@/lib/services/remodel-jobs";
import { makeUser, resetDb } from "./helpers";

let kathy = createMockKathyClient();
beforeEach(async () => {
  await resetDb();
  kathy = createMockKathyClient();
  setKathyClient(kathy);
});
afterAll(async () => {
  setKathyClient(null);
  await db.$disconnect();
});

async function sentInvoice() {
  const owner = await makeUser("owner", "o@x.test");
  const job = await createRemodelJob(owner, "bulldog", { title: "Maple kitchen", customerName: "Pat Doe", customerPhone: "5135550142", customerEmail: "pat@example.com", street: "1 Main St", city: "Cincinnati", state: "OH", zip: "45202", status: "in_progress", contractCents: 1_000_000, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" });
  const inv = await createInvoice(owner, job.id);
  await saveInvoice(owner, inv.id, { title: "Maple kitchen", issuedOn: "2026-12-01", dueOn: "2026-12-08", taxCents: 700, notes: "", items: [{ description: "Deposit", qty: 1, unitCents: 300_000 }] }, inv.version);
  await markSent(owner, inv.id);
  return { owner, id: inv.id, number: inv.number };
}

describe("books sync", () => {
  it("only the owner connects, and the key is checked", async () => {
    const office = await makeUser("office", "off@x.test", ["bulldog"]);
    await expect(saveKathyKey(office, "bulldog", "kathy_abc")).rejects.toThrow(/owner/);
    const owner = await makeUser("owner", "o@x.test");
    await expect(saveKathyKey(owner, "bulldog", "nope")).rejects.toThrow(/kathy_/);
    expect(await saveKathyKey(owner, "bulldog", "kathy_abc")).toBe("Test company");
    expect((await booksStatus("bulldog")).connected).toBe(true);
    expect(JSON.stringify((await db.setting.findUnique({ where: { key: "kathy_key:bulldog" } }))?.value)).not.toContain("kathy_abc");
    await removeKathyKey(owner, "bulldog");
    expect((await booksStatus("bulldog")).connected).toBe(false);
  });

  it("sends sent invoices with payments, then only what changed", async () => {
    const { owner, id, number } = await sentInvoice();
    expect(await syncBooks()).toBe(0); // nothing connected
    await saveKathyKey(owner, "bulldog", "kathy_abc");
    await recordInvoicePayment(owner, id, { amountCents: 100_000, paidOn: "2026-12-02", method: "check", reference: "1042" });
    expect(await syncBooks()).toBe(2); // the job, then its invoice
    const inv = await db.invoice.findUniqueOrThrow({ where: { id } });
    expect(kathy.jobs).toMatchObject([{ ref: `job:${inv.jobId}`, name: "Maple kitchen", status: "active", contract: 1_000_000, customer: { name: "Pat Doe" } }]);
    const [s] = kathy.sent;
    expect(s.job).toBe(`job:${inv.jobId}`);
    expect(s).toMatchObject({
      ref: `inv:${id}`, number, status: "open", date: "2026-12-01", due: "2026-12-08", tax: 700, total: 300_700,
      customer: { name: "Pat Doe", email: "pat@example.com", address: "1 Main St, Cincinnati, OH 45202" },
      payments: [{ date: "2026-12-02", amount: 100_000, how: "Check 1042" }],
    });
    expect(await syncBooks()).toBe(0);
    await applyAdjustment(owner, id, { kind: "discount", type: "fixed", value: 5_000, name: "Loyalty" });
    expect(await syncBooks()).toBe(1);
    expect(kathy.sent[1]).toMatchObject({ total: 295_700, lines: [{ price: 300_000 }, { what: "Loyalty", price: -5_000 }] });
    // Payment taken off, then voided.
    const p = await db.invoicePayment.findFirstOrThrow({ where: { invoiceId: id } });
    await deleteInvoicePayment(owner, p.id);
    await voidInvoice(owner, id);
    expect(await syncBooks()).toBe(1);
    expect(kathy.sent[2]).toMatchObject({ status: "void", payments: [] });
  });

  it("drafts stay out; refusals are kept and shown", async () => {
    const { owner, id } = await sentInvoice();
    const job = await db.invoice.findUniqueOrThrow({ where: { id } });
    await createInvoice(owner, job.jobId); // a draft
    await saveKathyKey(owner, "bulldog", "kathy_abc");
    kathy.fail.add(`inv:${id}`);
    expect(await syncBooks()).toBe(1); // the job went
    expect(kathy.sent.map((s) => s.ref)).toEqual([`inv:${id}`]);
    expect((await booksStatus("bulldog")).problems.map((p) => p.error)).toEqual(["Refused in test"]);
    // Not sent again until it changes, or the next night.
    expect(await syncBooks()).toBe(0);
    expect(kathy.sent).toHaveLength(1);
    kathy.fail.clear();
    expect(await syncBooks(new Date(Date.now() + 21 * 3_600_000))).toBe(1);
    expect((await booksStatus("bulldog")).problems).toEqual([]);
  });

  it("runs once a night, and the owner can send now", async () => {
    expect(booksHour(new Date("2026-12-18T08:04:00Z"))).toBe(true); // 3:04 am EST
    expect(booksHour(new Date("2026-07-18T07:14:00Z"))).toBe(true); // 3:14 am EDT
    expect(booksHour(new Date("2026-12-18T08:05:00Z"))).toBe(false);
    expect(booksHour(new Date("2026-12-18T15:04:00Z"))).toBe(false);
    const { owner } = await sentInvoice();
    await expect(sendBooksNow(owner, "bulldog")).rejects.toThrow(/Connect/);
    await saveKathyKey(owner, "bulldog", "kathy_abc");
    expect(await sendBooksNow(owner, "bulldog")).toEqual({ took: 2, left: 0 });
    const office = await makeUser("office", "off@x.test", ["bulldog"]);
    await expect(sendBooksNow(office, "bulldog")).rejects.toThrow(/owner/);
  });

  it("each company sends only its own", async () => {
    await sentInvoice();
    expect(await salesFor("degree")).toEqual([]);
    expect(await salesFor("bulldog")).toHaveLength(1);
  });

  it("reads each job's costs back from Kathy; they replace the CRM's own in job costing", async () => {
    const { owner, id } = await sentInvoice();
    const { jobId } = await db.invoice.findUniqueOrThrow({ where: { id } });
    await addExpense(owner, jobId, { date: "2026-12-01", category: "permit", vendor: "City", note: "", amountCents: 20_000 });
    expect((await jobCosts(owner, jobId)).costCents).toBe(20_000);
    await saveKathyKey(owner, "bulldog", "kathy_abc");
    await expect(addExpense(owner, jobId, { date: "2026-12-01", category: "permit", vendor: "City", note: "", amountCents: 1 })).rejects.toThrow(/Admin Kathy/);
    kathy.costLines.set(`job:${jobId}`, [
      { key: "d12", date: "2026-12-03", what: "Bill 12, Lumber Yard", account: "Materials", type: "materials", code: "", amount: 45_000 },
      { key: "h7", date: "2026-12-04", what: "Sam, 2.5 hours", account: "Labor hours", type: "labor", code: "", amount: 10_000 },
      { key: "b3.0", date: "2026-12-05", what: "Tile Pros", account: "Subcontractors", type: "subs", code: "T1", amount: 80_000 },
      { key: "b3.0", date: "2026-12-05", what: "duplicate", account: "", type: null, code: "", amount: 1 },
      { key: "bad", date: "soon", what: "no date", account: "", type: null, code: "", amount: 5 },
    ]);
    await syncBooks();
    let c = await jobCosts(owner, jobId);
    expect([c.fromBooks, c.materialsCents, c.laborCents, c.otherCents, c.costCents]).toEqual([true, 45_000, 10_000, 80_000, 135_000]);
    expect(c.books.map((b) => b.what)).toEqual(["Tile Pros", "Sam, 2.5 hours", "Bill 12, Lumber Yard"]);
    expect(c.booksJobId).toBe(100);
    // Kathy changes: a cost removed, one added. Read again only by the button (the nightly read waits 12 hours).
    kathy.costLines.set(`job:${jobId}`, [{ key: "d12", date: "2026-12-03", what: "Bill 12, Lumber Yard", account: "Materials", type: "materials", code: "", amount: 50_000 }]);
    await syncBooks();
    expect((await jobCosts(owner, jobId)).costCents).toBe(135_000);
    expect(await refreshJobCosts(owner, jobId)).toBe(1);
    c = await jobCosts(owner, jobId);
    expect([c.materialsCents, c.costCents]).toEqual([50_000, 50_000]);
    const other = await makeUser("office", "deg@x.test", ["degree"]);
    await expect(refreshJobCosts(other, jobId)).rejects.toThrow(/not found/);
    // Disconnected: back to the CRM's own costs.
    await removeKathyKey(owner, "bulldog");
    c = await jobCosts(owner, jobId);
    expect([c.fromBooks, c.costCents]).toEqual([false, 20_000]);
    await expect(refreshJobCosts(owner, jobId)).rejects.toThrow(/isn't connected/);
  });
});
