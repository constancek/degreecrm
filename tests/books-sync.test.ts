// Sending invoices and payments to Admin Kathy (the books).

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMockKathyClient, setKathyClient } from "@/lib/integrations/kathy";
import { booksHour, booksStatus, removeKathyKey, saveKathyKey, salesFor, sendBooksNow, syncBooks } from "@/lib/services/books-sync";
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
    expect(await syncBooks()).toBe(1);
    const [s] = kathy.sent;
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
    expect(await syncBooks()).toBe(0);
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
    expect(await sendBooksNow(owner, "bulldog")).toEqual({ took: 1, left: 0 });
    const office = await makeUser("office", "off@x.test", ["bulldog"]);
    await expect(sendBooksNow(office, "bulldog")).rejects.toThrow(/owner/);
  });

  it("each company sends only its own", async () => {
    await sentInvoice();
    expect(await salesFor("degree")).toEqual([]);
    expect(await salesFor("bulldog")).toHaveLength(1);
  });
});
