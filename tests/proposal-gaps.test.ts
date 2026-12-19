// Line attachments, dragged line order, the calculator, the AI line writer, requests after approval, invoice attachments.

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { createMemoryBlobStore, setBlobStore } from "@/lib/integrations/blob";
import { calculatedQty, calculatorOf } from "@/lib/quote-math";
import { createChangeOrder, markChangeOrderSent, openChangeOrders, saveChangeOrderItem } from "@/lib/services/change-orders";
import { addInvoiceFile, createInvoice, deleteDraftInvoice, deleteInvoiceFile, getInvoice, invoiceFile, invoiceFileByToken, markSent, saveInvoice, saveInvoiceNote, setInvoiceFileShared } from "@/lib/services/invoices";
import { writeLineItem } from "@/lib/services/item-writer";
import { addQuoteFile, answerChangeRequest, approveWithoutSignature, changeRequestsFor, customerChangeRequests, resolveRequestsOnUpdate, waitingChangeRequests, clientQuote, createQuote, deleteQuoteFile, getQuote, markQuoteSent, quoteFileByToken, reorderQuoteItems, requestQuoteChanges, saveQuoteItem, setItemFiles } from "@/lib/services/quotes";
import { makeUser, resetDb } from "./helpers";

beforeAll(() => setBlobStore(createMemoryBlobStore()));
beforeEach(resetDb);
afterAll(async () => {
  vi.unstubAllEnvs();
  setBlobStore(null);
  await db.$disconnect();
});

const png = (name: string) => ({ name, type: "image/png", bytes: Buffer.from("picture") });
const item = (name: string) => ({ name, description: "", qty: 1, unit: "ea", unitCents: 10_000, taxable: true, optional: false, textOnly: false, packageId: null });

async function proposal() {
  const owner = await makeUser("owner", "o@x.test");
  const customer = await db.customer.create({ data: { name: "Jay Sample", phone: "+15135550188" } });
  const { id } = await createQuote(owner, "bulldog", { customerId: customer.id, title: "Kitchen" });
  for (const n of ["Cabinets", "Tile", "Sink"]) await saveQuoteItem(owner, id, null, item(n));
  return { owner, id, q: await getQuote(owner, id) };
}
const names = async (owner: Awaited<ReturnType<typeof makeUser>>, id: string) => (await getQuote(owner, id)).items.map((i) => i.name);

describe("the calculator", () => {
  it("works out area, volume and slope", () => {
    expect(calculatedQty("area", { length: 12, width: 7.5 })).toBe(90);
    expect(calculatedQty("volume", { length: 10, width: 4, height: 0.5 })).toBe(20);
    expect(calculatedQty("pitch", { rise: 6, run: 12 })).toBe(13.42);
    expect(calculatedQty("area", { length: 12 })).toBeNull();
    expect(calculatorOf({ rise: 6, run: 12 })).toBe("pitch");
    expect(calculatorOf({})).toBe("area");
  });
});

describe("line order", () => {
  it("saves a dragged order, refuses a stale list and an approved proposal", async () => {
    const { owner, id, q } = await proposal();
    const [a, b, c] = q.items.map((i) => i.id);
    await reorderQuoteItems(owner, id, [c, a, b]);
    expect(await names(owner, id)).toEqual(["Sink", "Cabinets", "Tile"]);
    await expect(reorderQuoteItems(owner, id, [a, b])).rejects.toThrow(/Reload/);
    await expect(reorderQuoteItems(owner, id, [a, a, b])).rejects.toThrow(/Reload/);
    await approveWithoutSignature(owner, id, { signerName: "Jay Sample" });
    await expect(reorderQuoteItems(owner, id, [a, b, c])).rejects.toThrow();
    expect(await names(owner, id)).toEqual(["Sink", "Cabinets", "Tile"]);
  });
});

describe("attachments on a line", () => {
  it("shows a line's file to the customer, shares one file between lines, and cleans up", async () => {
    const { owner, id, q } = await proposal();
    const [a, b] = q.items;
    await addQuoteFile(owner, id, png("cabinet.png"), { itemId: a.id });
    await addQuoteFile(owner, id, png("office.png"));
    await db.quoteFile.updateMany({ where: { quoteId: id, name: "office.png" }, data: { shared: false } });
    let now = await getQuote(owner, id);
    const file = now.files.find((f) => f.name === "cabinet.png")!;
    const hidden = now.files.find((f) => f.name === "office.png")!;
    expect(now.items.find((i) => i.id === a.id)!.fileIds).toEqual([file.id]);

    await setItemFiles(owner, id, b.id, [file.id, "someone-elses-file"]);
    now = await getQuote(owner, id);
    expect(now.items.find((i) => i.id === b.id)!.fileIds).toEqual([file.id]);
    expect(clientQuote(now).items.map((i) => i.files.map((f) => f.name))).toEqual([["cabinet.png"], ["cabinet.png"], []]);

    // Nobody outside sees anything while it's a draft; then only files on a line (or shared) open.
    expect(await quoteFileByToken(now.token, file.id)).toBeNull();
    await markQuoteSent(owner, id);
    expect((await quoteFileByToken(now.token, file.id))!.file.name).toBe("cabinet.png");
    expect(await quoteFileByToken(now.token, hidden.id)).toBeNull();

    await deleteQuoteFile(owner, id, file.id);
    expect((await getQuote(owner, id)).items.every((i) => i.fileIds.length === 0)).toBe(true);
    await expect(addQuoteFile(owner, id, png("x.png"), { itemId: "nope" })).rejects.toThrow(/Item not found/);
  });

  it("still takes attachments after approval", async () => {
    const { owner, id, q } = await proposal();
    await approveWithoutSignature(owner, id, { signerName: "Jay Sample" });
    await addQuoteFile(owner, id, png("after.png"), { itemId: q.items[0].id });
    expect((await getQuote(owner, id)).items[0].fileIds).toHaveLength(1);
  });

  it("belongs to the company", async () => {
    const { id, q } = await proposal();
    const other = await makeUser("office", "deg@x.test", ["degree"]);
    await expect(setItemFiles(other, id, q.items[0].id, [])).rejects.toThrow();
    await expect(reorderQuoteItems(other, id, q.items.map((i) => i.id))).rejects.toThrow();
  });
});

describe("after approval", () => {
  it("keeps the customer's request for the office, and lists what waits for a signature", async () => {
    const { owner, id, q } = await proposal();
    await markQuoteSent(owner, id);
    await requestQuoteChanges(q.token, "Before: a deeper sink");
    expect(await changeRequestsFor(owner, id)).toEqual([]);
    await approveWithoutSignature(owner, id, { signerName: "Jay Sample" });
    await requestQuoteChanges(q.token, "After: add a pot filler");
    const asked = await changeRequestsFor(owner, id);
    expect(asked).toHaveLength(1);
    expect(asked[0].request).toBe("After: add a pot filler");
    expect(asked[0].status).toBe("pending");
    expect((await getQuote(owner, id)).status).toBe("accepted");

    const co = await createChangeOrder(owner, id, { title: "Pot filler" });
    await saveChangeOrderItem(owner, co.id, null, { name: "Pot filler", description: "", qty: 1, unit: "ea", unitCents: 45_000, taxable: false });
    expect(await openChangeOrders(id)).toEqual([]);
    await markChangeOrderSent(owner, co.id);
    expect((await openChangeOrders(id)).map((x) => x.c.number)).toEqual([co.number]);
  });
});

describe("change requests (DripJobs Confirm / Resolve)", () => {
  it("confirms, resolves with a reply the customer sees, and an updated proposal resolves the rest", async () => {
    const { owner, id, q } = await proposal();
    await markQuoteSent(owner, id);
    await requestQuoteChanges(q.token, "A deeper sink");
    await requestQuoteChanges(q.token, "Brushed brass handles");
    const [brass, sink] = await waitingChangeRequests(owner, id);
    expect(brass!.request).toBe("Brushed brass handles");

    // No email on file: the answer still counts, and says why nobody was emailed.
    expect(await answerChangeRequest(owner, sink!.id, { action: "confirm" })).toEqual({ notEmailed: "The customer has no email address" });
    await expect(answerChangeRequest(owner, sink!.id, { action: "confirm" })).rejects.toThrow("already confirmed");
    await answerChangeRequest(owner, sink!.id, { action: "resolve", reply: "Switched to the 10-inch sink." });
    await expect(answerChangeRequest(owner, sink!.id, { action: "resolve" })).rejects.toThrow("already resolved");
    expect((await waitingChangeRequests(owner, id)).map((r) => r.request)).toEqual(["Brushed brass handles"]);

    const mine = await customerChangeRequests(id);
    expect(mine.map((r) => [r.request, r.status, r.reply])).toEqual([
      ["Brushed brass handles", "pending", ""],
      ["A deeper sink", "resolved", "Switched to the 10-inch sink."],
    ]);
    await resolveRequestsOnUpdate(id);
    expect(await waitingChangeRequests(owner, id)).toEqual([]);
  });

  it("is the company's own", async () => {
    const { owner, id, q } = await proposal();
    await markQuoteSent(owner, id);
    await requestQuoteChanges(q.token, "A deeper sink");
    const [r] = await waitingChangeRequests(owner, id);
    const other = await makeUser("office", "deg@x.test", ["degree"]);
    await expect(answerChangeRequest(other, r!.id, { action: "confirm" })).rejects.toThrow();
  });
});

describe("the AI line writer", () => {
  it("suggests a name and description, and saves nothing", async () => {
    vi.stubEnv("AI_MOCK", "1");
    const owner = await makeUser("owner", "o@x.test");
    const r = await writeLineItem(owner, "bulldog", { name: "Shower", notes: "tile to the ceiling, waterproofing" });
    expect(r.name).toBeTruthy();
    expect(r.description).toBeTruthy();
    await expect(writeLineItem(owner, "bulldog", { name: "", notes: " " })).rejects.toThrow(/few words/);
    const other = await makeUser("office", "deg@x.test", ["degree"]);
    await expect(writeLineItem(other, "bulldog", { name: "", notes: "tile work" })).rejects.toThrow();
  });
});

describe("invoice attachments and notes", () => {
  async function invoice() {
    const { owner, id } = await proposal();
    await approveWithoutSignature(owner, id, { signerName: "Jay Sample" });
    const { jobId } = await getQuote(owner, id);
    const inv = await createInvoice(owner, jobId);
    await saveInvoice(owner, inv.id, { title: "Deposit", issuedOn: "2026-12-01", dueOn: "2026-12-08", taxCents: 0, notes: "", items: [{ description: "Deposit", qty: 1, unitCents: 5_000 }] }, inv.version);
    return { owner, inv };
  }

  it("shows a file to the customer until it's hidden", async () => {
    const { owner, inv } = await invoice();
    await addInvoiceFile(owner, inv.id, png("receipt.png"));
    const [f] = (await getInvoice(owner, inv.id)).files;
    expect(await invoiceFileByToken(inv.token, f.id)).toBeNull(); // a draft
    await markSent(owner, inv.id);
    expect((await invoiceFileByToken(inv.token, f.id))!.file.name).toBe("receipt.png");
    await setInvoiceFileShared(owner, inv.id, f.id, false);
    expect(await invoiceFileByToken(inv.token, f.id)).toBeNull();
    expect((await invoiceFile(owner, inv.id, f.id)).file.name).toBe("receipt.png");
    await saveInvoiceNote(owner, inv.id, " Paid by the daughter ");
    expect((await getInvoice(owner, inv.id)).companyNote).toBe("Paid by the daughter");
    await deleteInvoiceFile(owner, inv.id, f.id);
    expect((await getInvoice(owner, inv.id)).files).toEqual([]);
    await expect(addInvoiceFile(owner, inv.id, { name: "a.exe", type: "application/x-msdownload", bytes: Buffer.from("x") })).rejects.toThrow(/Photos and PDFs/);
    const other = await makeUser("office", "deg@x.test", ["degree"]);
    await expect(addInvoiceFile(other, inv.id, png("x.png"))).rejects.toThrow();
  });

  it("goes with a deleted draft", async () => {
    const { owner, inv } = await invoice();
    await addInvoiceFile(owner, inv.id, png("receipt.png"));
    await deleteDraftInvoice(owner, inv.id);
    expect(await db.invoiceFile.count()).toBe(0);
  });
});
