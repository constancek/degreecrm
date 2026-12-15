// Settings -> PDF options: work order fields, the main colour, and the other open invoices on an invoice PDF.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { docStyleOf } from "@/lib/company-look";
import { db } from "@/lib/db";
import { saveDocStyle } from "@/lib/services/company-look";
import { getInvoice, otherOpenInvoices } from "@/lib/services/invoices";
import { startCrewLink, workOrder, workOrderByToken } from "@/lib/services/job-extras";
import { createRemodelJob } from "@/lib/services/remodel-jobs";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const job = (over: object = {}) => ({ title: "Deck", customerName: "Dana Sample", customerPhone: "5135550141", customerEmail: "", street: "9 Pine", city: "Mason", state: "OH", zip: "", status: "scheduled" as const, contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "Dog in the yard", ...over });

describe("work order", () => {
  it("shows what it always did by default, and leaves out what the owner turns off", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const j = await createRemodelJob(owner, "bulldog", job());
    await db.jobTask.create({ data: { jobId: j.id, title: "Cover the floor", sortOrder: 1 } });
    const [jf, cf] = await Promise.all([
      db.customField.create({ data: { companyId: "bulldog", record: "job", label: "Permit", kind: "text" } }),
      db.customField.create({ data: { companyId: "bulldog", record: "customer", label: "Alarm code", kind: "text" } }),
    ]);
    await db.job.update({ where: { id: j.id }, data: { customFields: { [jf.id]: "P-55" } } });
    await db.customer.update({ where: { id: j.customerId! }, data: { customFields: { [cf.id]: "1234" } } });
    const token = await startCrewLink(owner, j.id);

    const usual = await workOrder(owner, j.id);
    expect(usual).toMatchObject({ customer: { name: "Dana Sample", phone: "+15135550141" }, property: { street: "9 Pine" }, job: { notes: "Dog in the yard" }, jobFields: [], customerFields: [] });
    expect(usual.tasks).toHaveLength(1);

    const style = docStyleOf({});
    await saveDocStyle(owner, "bulldog", { ...style, workOrder: { ...style.workOrder, address: false, phone: false, instructions: false, checklist: false, jobFields: true, customerFields: true } });
    const wo = await workOrder(owner, j.id);
    expect(wo).toMatchObject({ customer: { name: "Dana Sample", phone: null }, property: null, job: { notes: "" }, tasks: [], jobFields: [{ label: "Permit", shown: "P-55" }], customerFields: [{ label: "Alarm code", shown: "1234" }] });
    // The crew's link never carries the customer or their fields.
    expect(await workOrderByToken(token)).toMatchObject({ customer: null, customerFields: [], jobFields: [{ label: "Permit" }] });
    expect(JSON.stringify(await workOrderByToken(token))).not.toContain("1234");
  });
});

describe("other open invoices", () => {
  it("are this customer's sent ones with a balance, from the same company", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const a = await createRemodelJob(owner, "bulldog", job());
    const b = await createRemodelJob(owner, "bulldog", job({ title: "Porch" }));
    const other = await createRemodelJob(owner, "bulldog", job({ title: "Shed", customerName: "Someone Else", customerPhone: "5135550142" }));
    await db.job.update({ where: { id: b.id }, data: { customerId: a.customerId } });
    const inv = (jobId: string, number: string, status: "draft" | "sent" | "void", paid = 0) =>
      db.invoice.create({ data: { companyId: "bulldog", jobId, number, status, title: "", issuedOn: "2031-01-01", dueOn: "2031-01-15", token: `tok-${number}`, items: { create: { description: "Work", qty: 1, unitCents: 50_000, sortOrder: 0 } }, ...(paid ? { payments: { create: { amountCents: paid, paidOn: "2031-01-02", method: "check" } } } : {}) } });
    const main = await inv(a.id, "T-1", "sent");
    await inv(b.id, "T-2", "sent", 10_000);
    await inv(b.id, "T-3", "sent", 50_000);
    await inv(b.id, "T-4", "draft");
    await inv(b.id, "T-5", "void");
    await inv(other.id, "T-6", "sent");
    expect((await getInvoice(owner, main.id)).balanceCents).toBe(50_000);
    expect(await otherOpenInvoices(main.id)).toMatchObject([{ number: "T-2", title: "Porch", balanceCents: 40_000 }]);
  });
});
