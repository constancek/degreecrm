// Remodel invoices: drafts, sending, payments, voiding, who can see what.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import { invoiceSums } from "@/lib/invoice-labels";
import { createInvoiceWithJob, invoiceExportRows, invoiceJobChoices, invoicesToReceive, applyAdjustment, invoiceProducts, invoiceSalespeople, removeAdjustment, saveInvoiceDetails, contractSummary, createInvoice, deleteDraftInvoice, deleteInvoicePayment, getInvoice, invoiceByToken, listInvoices, markSent, recordInvoicePayment, saveInvoice, textInvoice, voidInvoice, type InvoiceInput } from "@/lib/services/invoices";
import { createRemodelJob, deleteRemodelJob, setRemodelStatus } from "@/lib/services/remodel-jobs";
import { customerMoney } from "@/lib/services/customers";
import type { StaffActor } from "@/lib/session";
import { makeUser, resetDb } from "./helpers";

beforeEach(async () => {
  await resetDb();
  await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "" } });
});
afterAll(async () => {
  setQuoClient(null);
  await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "" } });
  await db.$disconnect();
});

const body = (over: Partial<InvoiceInput> = {}): InvoiceInput => ({ title: "Maple kitchen", issuedOn: "2026-12-01", dueOn: "2026-12-08", taxCents: 0, notes: "", items: [{ description: "Deposit", qty: 1, unitCents: 300_000 }], ...over });
const pay = (amountCents: number) => ({ amountCents, paidOn: "2026-12-02", method: "check", reference: "1042" });
const newJob = (owner: StaffActor) =>
  createRemodelJob(owner, "bulldog", { title: "Maple kitchen", customerName: "Pat Doe", customerPhone: "5135550142", customerEmail: "", street: "", city: "", state: "", zip: "", status: "in_progress", contractCents: 1_000_000, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" });
async function setup(items = body()) {
  const owner = await makeUser("owner", "o@x.test");
  const job = await newJob(owner);
  const inv = await createInvoice(owner, job.id);
  await saveInvoice(owner, inv.id, items, inv.version);
  return { owner, job, id: inv.id, number: inv.number, token: inv.token };
}

describe("invoiceSums", () => {
  const inv = (over: object = {}) => ({ status: "sent" as const, dueOn: "2026-12-10", taxCents: 100, items: [{ qty: 1.5, unitCents: 1_000 }], payments: [] as { amountCents: number }[], adjustments: [] as { kind: string; amountCents: number }[], ...over });
  it("works out the state from payments and the due date", () => {
    expect(invoiceSums(inv(), "2026-12-10")).toMatchObject({ totalCents: 1_600, balanceCents: 1_600, state: "sent" });
    expect(invoiceSums(inv(), "2026-12-11").state).toBe("overdue");
    expect(invoiceSums(inv({ payments: [{ amountCents: 600 }] }), "2026-12-10")).toMatchObject({ balanceCents: 1_000, state: "partial" });
    expect(invoiceSums(inv({ payments: [{ amountCents: 1_600 }] }), "2027-01-01").state).toBe("paid");
    expect(invoiceSums(inv({ status: "void" }), "2027-01-01")).toMatchObject({ balanceCents: 0, state: "void" });
  });
});

describe("invoices", () => {
  it("numbers them, keeps drafts private, and tracks the contract", async () => {
    const { owner, job, id, number, token } = await setup();
    expect(number).toBe("BRG-INV-1001");
    expect(await invoiceByToken(token)).toBeNull();
    const before = await listInvoices(owner, { companyId: "bulldog", jobId: job.id, filter: "all" });
    expect(contractSummary(1_000_000, before)).toMatchObject({ billedCents: 0, toBillCents: 1_000_000 });
    await markSent(owner, id);
    expect((await invoiceByToken(token))?.number).toBe(number);
    await recordInvoicePayment(owner, id, pay(100_000));
    const after = await listInvoices(owner, { companyId: "bulldog", jobId: job.id, filter: "all" });
    expect(contractSummary(1_000_000, after)).toEqual({ contractCents: 1_000_000, billedCents: 300_000, receivedCents: 100_000, owedCents: 200_000, toBillCents: 700_000 });
    expect(await invoiceByToken("x".repeat(32))).toBeNull();
  });

  it("moves a job along from the step row, only for people in that company", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const job = await newJob(owner);
    const done = await setRemodelStatus(owner, job.id, "completed");
    expect(done.completedAt).toBeInstanceOf(Date);
    expect((await setRemodelStatus(owner, job.id, "in_progress")).completedAt).toBeNull();
    expect(await db.activity.count({ where: { jobId: job.id, type: "job_status" } })).toBe(2);
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    await expect(setRemodelStatus(degreeOnly, job.id, "completed")).rejects.toThrow("Job not found");
    await expect(setRemodelStatus(owner, job.id, "bogus" as never)).rejects.toThrow("Unknown status");
  });

  it("adds up a customer's lifetime value and what they owe", async () => {
    const { owner, job, id } = await setup();
    const customerId = job.customerId!;
    expect(await customerMoney(owner, customerId, "2026-12-10")).toEqual({ paidCents: 0, owedCents: 0, unpaidInvoices: 0 }); // drafts aren't owed
    await markSent(owner, id);
    await recordInvoicePayment(owner, id, pay(100_000));
    expect(await customerMoney(owner, customerId, "2026-12-10")).toEqual({ paidCents: 100_000, owedCents: 200_000, unpaidInvoices: 1 });
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    await expect(customerMoney(degreeOnly, customerId, "2026-12-10")).rejects.toThrow();
  });

  it("won't send an empty invoice or save over someone else's edit", async () => {
    const { owner, id } = await setup(body({ items: [] }));
    await expect(markSent(owner, id)).rejects.toThrow("Add at least one line");
    await expect(saveInvoice(owner, id, body(), 1)).rejects.toThrow("Someone else changed this invoice");
    await expect(saveInvoice(owner, id, body({ dueOn: "2026-11-01" }), 2)).rejects.toThrow("before the invoice date");
    await expect(saveInvoice(owner, id, body({ items: [{ description: "", qty: 1, unitCents: 5 }] }), 2)).rejects.toThrow("no description");
  });

  it("never takes more than is owed, even for two payments at once", async () => {
    const { owner, id } = await setup();
    await expect(recordInvoicePayment(owner, id, pay(100))).rejects.toThrow("Send the invoice");
    await markSent(owner, id);
    await expect(recordInvoicePayment(owner, id, pay(300_001))).rejects.toThrow("Only $3,000 is owed");
    const both = await Promise.allSettled([recordInvoicePayment(owner, id, pay(200_000)), recordInvoicePayment(owner, id, pay(200_000))]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await getInvoice(owner, id)).balanceCents).toBe(100_000);
  });

  it("locks once paid, voids only without payments, and protects the job", async () => {
    const { owner, job, id, token } = await setup();
    await markSent(owner, id);
    const p = await recordInvoicePayment(owner, id, pay(300_000));
    await expect(saveInvoice(owner, id, body(), 2)).rejects.toThrow("has payments");
    await expect(voidInvoice(owner, id)).rejects.toThrow("Remove its payments");
    await expect(deleteDraftInvoice(owner, id)).rejects.toThrow("Only drafts");
    await expect(deleteRemodelJob(owner, job.id)).rejects.toThrow("invoices the customer was sent");
    const office = await makeUser("office", "office@x.test", ["bulldog"]);
    await expect(deleteInvoicePayment(office, p.id)).rejects.toThrow("Only the owner");
    await deleteInvoicePayment(owner, p.id);
    await voidInvoice(owner, id);
    expect(await invoiceByToken(token)).toMatchObject({ state: "void", balanceCents: 0 });
    await expect(recordInvoicePayment(owner, id, pay(1))).rejects.toThrow("void");
  });

  it("texts from Bulldog's own number, then reminds", async () => {
    const quo = createMockQuoClient();
    setQuoClient(quo);
    const { owner, job, id, token } = await setup(body({ dueOn: "2099-01-05" }));
    await expect(textInvoice(owner, id)).rejects.toThrow("no texting number");
    expect(quo.sent).toHaveLength(0);
    await db.company.update({ where: { id: "bulldog" }, data: { textFrom: "+15135550100" } });
    // Bulldog starts in test mode: the customer's number must be one of its test numbers.
    await expect(textInvoice(owner, id)).rejects.toThrow("test mode");
    expect(quo.sent).toHaveLength(0);
    await db.company.update({ where: { id: "bulldog" }, data: { testPhones: ["+15135550142"] } });
    await textInvoice(owner, id);
    await textInvoice(owner, id);
    expect(quo.sent.map((s) => s.to)).toEqual(["+15135550142", "+15135550142"]);
    expect(quo.sent[0]!.content).toContain(`/i/${token}`);
    expect(quo.sent[0]!.content).toContain("$3,000");
    expect(quo.sent[1]!.content).toContain("a reminder");
    await db.customer.update({ where: { id: job.customerId! }, data: { smsOptOut: true } });
    await expect(textInvoice(owner, id)).rejects.toThrow("asked not to get texts");
  });

  it("hides them from people outside the company", async () => {
    const { owner, job, id } = await setup();
    const tech = await makeUser("tech", "t@x.test");
    const degreeOffice = await makeUser("office", "d@x.test", ["degree"]);
    for (const who of [tech, degreeOffice]) {
      await expect(getInvoice(who, id)).rejects.toThrow("not found");
      await expect(createInvoice(who, job.id)).rejects.toThrow("not found");
      await expect(listInvoices(who, { companyId: "bulldog" })).rejects.toThrow("access");
    }
    expect(await listInvoices(owner, { companyId: "bulldog", filter: "draft" })).toHaveLength(1);
  });

  it("works out tax from the taxable lines at the invoice's rate", async () => {
    const { owner, id } = await setup(
      body({ taxCents: 999, taxBps: 780, items: [{ description: "Cabinets", qty: 1, unitCents: 100_000 }, { description: "Labor", qty: 1, unitCents: 50_000, taxable: false }] }),
    );
    const inv = await getInvoice(owner, id);
    expect(inv).toMatchObject({ taxBps: 780, taxCents: 7_800, subtotalCents: 150_000, totalCents: 157_800 });
    expect(inv.items.map((i) => i.taxable)).toEqual([true, false]);
    // No rate: the typed amount stands.
    await saveInvoice(owner, id, body({ taxCents: 1_234, taxBps: null }), inv.version);
    expect(await getInvoice(owner, id)).toMatchObject({ taxBps: null, taxCents: 1_234 });
    await expect(saveInvoice(owner, id, body({ taxBps: 3_000 }), inv.version + 1)).rejects.toThrow("over 25%");
  });

  it("applies late fees and discounts on a sent invoice that already has payments", async () => {
    const { owner, id, job } = await setup();
    await markSent(owner, id);
    await recordInvoicePayment(owner, id, pay(100_000));
    // Fixed late fee, default name.
    await applyAdjustment(owner, id, { kind: "late_fee", type: "fixed", value: 5_000, name: "" });
    let inv = await getInvoice(owner, id);
    expect(inv).toMatchObject({ lateFeeCents: 5_000, totalCents: 305_000, balanceCents: 205_000 });
    expect(inv.adjustments[0]).toMatchObject({ name: "Late fee", kind: "late_fee", percentBps: null });
    // 10% discount works off what's still owed.
    await applyAdjustment(owner, id, { kind: "discount", type: "percent", value: 1_000, name: "Loyal customer", note: "Thanks" });
    inv = await getInvoice(owner, id);
    expect(inv.adjustments[1]).toMatchObject({ name: "Loyal customer", amountCents: 20_500, percentBps: 1_000, note: "Thanks" });
    expect(inv).toMatchObject({ discountCents: 20_500, totalCents: 284_500, balanceCents: 184_500 });
    await expect(applyAdjustment(owner, id, { kind: "discount", type: "fixed", value: 184_501, name: "" })).rejects.toThrow("can't be more than that");
    await expect(applyAdjustment(owner, id, { kind: "discount", type: "percent", value: 10_001, name: "" })).rejects.toThrow("over 100");
    const acts = await db.activity.findMany({ where: { jobId: job.id, type: { in: ["invoice_late_fee", "invoice_discount"] } } });
    expect(acts).toHaveLength(2);
    // Removing the discount puts it back on what's owed.
    await removeAdjustment(owner, inv.adjustments[1]!.id);
    expect((await getInvoice(owner, id)).balanceCents).toBe(205_000);
    // A late fee the customer has paid into can't be removed.
    await recordInvoicePayment(owner, id, pay(205_000));
    await expect(removeAdjustment(owner, inv.adjustments[0]!.id)).rejects.toThrow("already paid part of this fee");
    expect((await getInvoice(owner, id)).state).toBe("paid");
  });

  it("a discount on a draft counts in the editor's total check", async () => {
    const { owner, id } = await setup();
    await applyAdjustment(owner, id, { kind: "discount", type: "fixed", value: 250_000, name: "" });
    const inv = await getInvoice(owner, id);
    expect(inv.totalCents).toBe(50_000);
    await expect(saveInvoice(owner, id, body({ items: [{ description: "Deposit", qty: 1, unitCents: 100_000 }] }), inv.version)).rejects.toThrow("more than its new total");
  });

  it("changes the number, salesperson and address, even after payments", async () => {
    const { owner, id, job } = await setup();
    await markSent(owner, id);
    await recordInvoicePayment(owner, id, pay(1_000));
    const office = await makeUser("office", "sam@x.test", ["bulldog"]);
    const other = await makeUser("office", "deg@x.test", ["degree"]);
    expect((await invoiceSalespeople(owner, "bulldog")).map((u) => u.name).sort()).toEqual(["o", "sam"]);
    const prop = await db.property.create({ data: { customerId: job.customerId!, street: "4 Elm St", city: "Mason", state: "OH", zip: "45040" } });
    await saveInvoiceDetails(office, id, { number: "BRG-INV-9001", salespersonId: office.id, propertyId: prop.id });
    const inv = await getInvoice(owner, id);
    expect(inv).toMatchObject({ number: "BRG-INV-9001", salespersonId: office.id, propertyId: prop.id });
    expect(inv.site?.street).toBe("4 Elm St");
    await expect(saveInvoiceDetails(office, id, { number: "BRG-INV-9001", salespersonId: other.id, propertyId: null })).rejects.toThrow("works in this company");
    const second = await createInvoice(owner, job.id);
    await expect(saveInvoiceDetails(owner, second.id, { number: "BRG-INV-9001", salespersonId: null, propertyId: null })).rejects.toThrow("already has the number");
    await expect(saveInvoiceDetails(owner, second.id, { number: "bad<number>", salespersonId: null, propertyId: null })).rejects.toThrow("Use letters");
    const stranger = await db.customer.create({ data: { name: "Someone Else" } });
    const theirs = await db.property.create({ data: { customerId: stranger.id, street: "1 Other Rd", city: "Mason", state: "OH" } });
    await expect(saveInvoiceDetails(owner, second.id, { number: second.number, salespersonId: null, propertyId: theirs.id })).rejects.toThrow("this customer's addresses");
  });

  it("lists the company's active products for the editor", async () => {
    const owner = await makeUser("owner", "o@x.test");
    await db.catalogItem.createMany({ data: [{ companyId: "bulldog", name: "Vanity", unitCents: 45_000, taxable: true }, { companyId: "bulldog", name: "Old", active: false }, { companyId: "degree", name: "Filter" }] });
    expect((await invoiceProducts(owner, "bulldog")).map((p) => p.name)).toEqual(["Vanity"]);
  });

  it("filters by amount, paid or balance, and exports what's shown", async () => {
    const { owner, id, job } = await setup();
    await markSent(owner, id);
    await recordInvoicePayment(owner, id, { ...pay(100_000), note: "Left at the office", isDeposit: true });
    const second = await createInvoice(owner, job.id);
    await saveInvoice(owner, second.id, body({ items: [{ description: "Tile", qty: 1, unitCents: 50_000 }] }), second.version);
    const nums = async (amount: Parameters<typeof listInvoices>[1]["amount"]) => (await listInvoices(owner, { companyId: "bulldog", filter: "all", amount })).map((i) => i.id);
    expect(await nums({ field: "amount", op: "gt", cents: 100_000 })).toEqual([id]);
    expect(await nums({ field: "amount", op: "eq", cents: 50_000 })).toEqual([second.id]);
    expect(await nums({ field: "paid", op: "eq", cents: 100_000 })).toEqual([id]);
    expect(await nums({ field: "balance", op: "lt", cents: 200_001 })).toEqual([second.id, id]);
    const p = (await getInvoice(owner, id)).payments[0]!;
    expect(p).toMatchObject({ note: "Left at the office", isDeposit: true });
    const rows = await invoiceExportRows(owner, { companyId: "bulldog", filter: "all" });
    expect(rows[0]).toEqual(["Invoice", "Status", "Customer", "Job", "Title", "Date", "Due", "Amount", "Paid", "Balance", "Salesperson"]);
    expect(rows.find((r) => r[1] === "Partly paid" || r[1] === "Overdue")?.slice(7, 10)).toEqual(["3000.00", "1000.00", "2000.00"]);
    // Receive payment from the list offers only sent invoices that owe something.
    expect((await invoicesToReceive(owner, "bulldog")).map((i) => [i.id, i.balanceCents])).toEqual([[id, 200_000]]);
  });

  it("makes a new job and its invoice in one step, or puts it on an open job", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const inv = await createInvoiceWithJob(owner, "bulldog", {
      salespersonId: owner.id,
      job: { title: "Deck repair", customerName: "Lee Park", customerPhone: "5135550199", customerEmail: "", street: "12 Oak St", city: "Mason", state: "OH", zip: "45040", status: "in_progress", contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" },
    });
    const full = await getInvoice(owner, inv.id);
    expect(full).toMatchObject({ salespersonId: owner.id, title: "Deck repair" });
    expect(full.job.customer?.name).toBe("Lee Park");
    expect(full.site?.street).toBe("12 Oak St");
    const choices = await invoiceJobChoices(owner, "bulldog");
    expect(choices[0]!.label).toContain("Deck repair");
    const again = await createInvoiceWithJob(owner, "bulldog", { jobId: full.jobId });
    expect((await getInvoice(owner, again.id)).jobId).toBe(full.jobId);
    await expect(createInvoiceWithJob(owner, "bulldog", {})).rejects.toThrow("Pick a job");
    const degreeJob = await db.job.create({ data: { companyId: "degree", number: "X-1", title: "Other", totalCents: 0, depositCents: 0 } });
    await expect(createInvoiceWithJob(owner, "bulldog", { jobId: degreeJob.id })).rejects.toThrow("not found");
  });
});
