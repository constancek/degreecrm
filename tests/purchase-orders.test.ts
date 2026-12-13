// Bulldog remodel jobs and purchase orders: numbering, money, statuses, who can see what.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createMockQuoClient, setQuoClient } from "@/lib/integrations/quo";
import { createMockDiscordClient, setDiscordClient } from "@/lib/integrations/discord";
import { createMockGeocodingClient, setGeocodingClient } from "@/lib/integrations/google-maps";
import { createLead } from "@/lib/services/leads";
import { listCompanies } from "@/lib/services/companies";
import { completeJob, createFinalInvoice, getJob, listJobs, recordFinalPayment } from "@/lib/services/jobs";
import { boardData } from "@/lib/services/dispatch";
import { createPurchaseOrder, deletePurchaseOrder, derivePoStatus, getPurchaseOrder, listPurchaseOrders, openJobsFor, poTotalCents, savePurchaseOrder, summarizePos, type PoInput } from "@/lib/services/purchase-orders";
import { createRemodelJob, deleteRemodelJob, getRemodelJob, jobActivity, listRemodelJobs, updateRemodelJob, type RemodelJobInput } from "@/lib/services/remodel-jobs";
import { runTick } from "@/lib/jobs/tick";
import { makeUser, resetDb } from "./helpers";

const quo = createMockQuoClient();
const discord = createMockDiscordClient();
setQuoClient(quo);
setDiscordClient(discord);
setGeocodingClient(createMockGeocodingClient());

beforeEach(async () => {
  await resetDb();
  quo.sent.length = 0;
});
afterAll(() => db.$disconnect());

const job = (over: Partial<RemodelJobInput> = {}): RemodelJobInput => ({
  title: "Maple kitchen",
  customerName: "Jordan Maple",
  customerPhone: "513-555-0142",
  customerEmail: "",
  street: "12 Maple St",
  city: "Cincinnati",
  state: "OH",
  zip: "45208",
  status: "in_progress",
  contractCents: 4_500_000,
  materialsBudgetCents: 1_000_000,
  startDate: "2026-12-01",
  endDate: "2027-01-15",
  notes: "",
  ...over,
});
const item = (over: Partial<PoInput["items"][number]> = {}): PoInput["items"][number] => ({ description: "2x4x8 stud", location: "Kitchen", qty: 10, unit: "ea", unitCents: 425, status: "needed", ...over });
const po = (over: Partial<PoInput> = {}): PoInput => ({
  vendor: "Test Supply",
  status: "draft",
  orderedOn: "",
  expectedOn: "",
  receivedOn: "",
  taxCents: 0,
  deliveryCents: 0,
  paid: false,
  paidOn: "",
  paidMethod: "",
  vendorRef: "",
  notes: "",
  items: [item()],
  ...over,
});

describe("purchase order math", () => {
  it("adds lines, tax and delivery; returned lines and cancelled POs are zero", () => {
    const items = [item({ qty: 2.5, unitCents: 333 }), item({ qty: 1, unitCents: 10_000, status: "returned" })];
    expect(poTotalCents({ status: "ordered", taxCents: 100, deliveryCents: 5_000, items })).toBe(833 + 100 + 5_000);
    expect(poTotalCents({ status: "cancelled", taxCents: 100, deliveryCents: 5_000, items })).toBe(0);
  });

  it("status follows the lines once ordered", () => {
    const s = (...st: PoInput["items"][number]["status"][]) => st.map((status) => ({ status }));
    expect(derivePoStatus("ordered", s("ordered", "ordered"))).toBe("ordered");
    expect(derivePoStatus("ordered", s("received", "ordered"))).toBe("partial");
    expect(derivePoStatus("ordered", s("received", "installed", "returned"))).toBe("received");
    expect(derivePoStatus("received", s("backordered"))).toBe("ordered");
    expect(derivePoStatus("ordered", s("returned"))).toBe("ordered");
    expect(derivePoStatus("draft", s("received"))).toBe("draft");
    expect(derivePoStatus("cancelled", s("received"))).toBe("cancelled");
  });
});

describe("remodel jobs", () => {
  it("are numbered per company and linked to a customer and address", async () => {
    const owner = await makeUser("owner", "owner@test.dev");
    const a = await createRemodelJob(owner, "bulldog", job());
    const b = await createRemodelJob(owner, "bulldog", job({ title: "Maple bath" }));
    expect([a.number, b.number]).toEqual(["BRG-1001", "BRG-1002"]);
    // Same phone and street: one customer, one property.
    expect(b.customerId).toBe(a.customerId);
    expect(b.propertyId).toBe(a.propertyId);
    expect(a.customer).toMatchObject({ name: "Jordan Maple", phone: "+15135550142" });
  });

  it("get different numbers when created at the same time", async () => {
    const owner = await makeUser("owner", "owner@test.dev");
    const made = await Promise.all(Array.from({ length: 6 }, (_, i) => createRemodelJob(owner, "bulldog", job({ title: `Job ${i}`, customerPhone: "" }))));
    expect(new Set(made.map((j) => j.number)).size).toBe(6);
  });

  it("refuse bad input and Degree as the company", async () => {
    const owner = await makeUser("owner", "owner@test.dev");
    await expect(createRemodelJob(owner, "bulldog", job({ title: " " }))).rejects.toThrow("Give the job a name");
    await expect(createRemodelJob(owner, "bulldog", job({ startDate: "2026-12-10", endDate: "2026-12-01" }))).rejects.toThrow("before the start date");
    await expect(createRemodelJob(owner, "bulldog", job({ customerPhone: "123" }))).rejects.toThrow("US number");
    await expect(createRemodelJob(owner, "degree", job())).rejects.toThrow("signed estimate");
    expect(await db.job.count()).toBe(0);
    expect(await db.customer.count()).toBe(0);
  });

  it("edits change the customer, log the status, and don't steal another customer's phone", async () => {
    const owner = await makeUser("owner", "owner@test.dev");
    const a = await createRemodelJob(owner, "bulldog", job());
    await createRemodelJob(owner, "bulldog", job({ title: "Other", customerName: "Sam Other", customerPhone: "513-555-0143" }));
    await updateRemodelJob(owner, a.id, job({ status: "on_hold", customerEmail: "Jordan@Example.com", zip: "45209" }));
    const after = await getRemodelJob(owner, a.id);
    expect(after).toMatchObject({ status: "on_hold", customer: { email: "jordan@example.com" }, property: { zip: "45209" } });
    expect((await jobActivity(a.id)).map((x) => x.body)).toContain("Status changed to On hold");
    await expect(updateRemodelJob(owner, a.id, job({ customerPhone: "513-555-0143" }))).rejects.toThrow("already belongs to Sam Other");
  });

  it("never reach Degree's texts, Discord, lists, dispatch or invoicing", async () => {
    const owner = await makeUser("owner", "owner@test.dev");
    const a = await createRemodelJob(owner, "bulldog", job());
    const before = discord.sent.length;
    await updateRemodelJob(owner, a.id, job({ status: "completed" }));
    await completeJob(owner, a.id);
    await runTick(new Date("2027-03-01T15:00:00Z"));
    expect(quo.sent).toHaveLength(0);
    expect(discord.sent.length).toBe(before);
    expect(await listJobs(owner)).toHaveLength(0);
    await expect(getJob(owner, a.id)).rejects.toThrow("not found");
    await expect(createFinalInvoice(owner, a.id)).rejects.toThrow("service jobs");
    await expect(recordFinalPayment(owner, a.id, { method: "check", amountCents: 100 })).rejects.toThrow("service jobs");
    expect(await db.payment.count()).toBe(0);
    const board = await boardData(owner, { from: new Date("2026-12-01"), to: new Date("2026-12-31") });
    expect(board.unscheduledJobs).toHaveLength(0);
  });
});

describe("purchase orders", () => {
  async function setup() {
    const owner = await makeUser("owner", "owner@test.dev");
    const j = await createRemodelJob(owner, "bulldog", job());
    const p = await createPurchaseOrder(owner, j.id);
    return { owner, j, p };
  }

  it("save lines, work out the status, and fill in dates", async () => {
    const { owner, j, p } = await setup();
    expect(p.number).toBe("PO-1001");
    const saved = await savePurchaseOrder(
      owner,
      p.id,
      po({ status: "ordered", expectedOn: "2020-01-01", taxCents: 300, items: [item({ status: "received" }), item({ description: "Sink", qty: 1, unitCents: 20_000, status: "backordered" }), item({ description: "  ", unitCents: 0 })] }),
      p.updatedAt,
    );
    expect(saved.status).toBe("partial");
    expect(saved.items.map((i) => i.description)).toEqual(["2x4x8 stud", "Sink"]);
    const [row] = await listPurchaseOrders(owner, { companyId: "bulldog", q: "sink" });
    expect(row).toMatchObject({ totalCents: 4_250 + 20_000 + 300, openItems: 1, late: true });

    const done = await savePurchaseOrder(owner, p.id, po({ status: "ordered", paid: true, paidMethod: "Check", items: [item({ status: "installed" })] }), saved.updatedAt);
    expect(done.status).toBe("received");
    expect(done.receivedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(done.paidOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(await listPurchaseOrders(owner, { companyId: "bulldog" })).toHaveLength(0); // not open any more
    const all = await listPurchaseOrders(owner, { companyId: "bulldog", jobId: j.id, filter: "all" });
    expect(summarizePos(all)).toMatchObject({ committedCents: 4_250, paidCents: 4_250, unpaidCents: 0, openItems: [] });
    expect((await listRemodelJobs(owner, { companyId: "bulldog" }))[0]).toMatchObject({ poCount: 1, committedCents: 4_250, openItems: 0 });
  });

  it("a second person's save doesn't overwrite the first", async () => {
    const { owner, p } = await setup();
    await savePurchaseOrder(owner, p.id, po({ vendor: "First" }), p.updatedAt);
    await expect(savePurchaseOrder(owner, p.id, po({ vendor: "Second", items: [] }), p.updatedAt)).rejects.toThrow("Someone else changed this PO");
    const now = await getPurchaseOrder(owner, p.id);
    expect(now.vendor).toBe("First");
    expect(now.items).toHaveLength(1);
  });

  it("refuse negative amounts and priced lines with no name", async () => {
    const { owner, p } = await setup();
    await expect(savePurchaseOrder(owner, p.id, po({ taxCents: -1 }), p.updatedAt)).rejects.toThrow("negative");
    await expect(savePurchaseOrder(owner, p.id, po({ items: [item({ description: "" })] }), p.updatedAt)).rejects.toThrow("no item name");
  });

  it("deleting a PO keeps the job's history; deleting the job removes its POs", async () => {
    const { owner, j, p } = await setup();
    await deletePurchaseOrder(owner, p.id);
    expect((await jobActivity(j.id)).map((a) => a.type)).toContain("po_deleted");
    await createPurchaseOrder(owner, j.id);
    await deleteRemodelJob(owner, j.id);
    expect(await db.purchaseOrder.count()).toBe(0);
    expect(await db.customer.count()).toBe(1);
  });
});

describe("who can see which company", () => {
  it("owner: both; office: the ones they're given; tech: neither", async () => {
    const owner = await makeUser("owner", "owner@test.dev");
    const bulldogOffice = await makeUser("office", "b@test.dev", ["bulldog"]);
    const degreeOffice = await makeUser("office", "d@test.dev", ["degree"]);
    const tech = await makeUser("tech", "t@test.dev");
    const ids = async (u: typeof owner) => (await listCompanies(u)).map((c) => c.id);
    expect(await ids(owner)).toEqual(["degree", "bulldog"]);
    expect(await ids(bulldogOffice)).toEqual(["bulldog"]);
    expect(await ids(degreeOffice)).toEqual(["degree"]);
    expect(await ids(tech)).toEqual([]);

    const j = await createRemodelJob(bulldogOffice, "bulldog", job());
    const p = await createPurchaseOrder(bulldogOffice, j.id);
    for (const outsider of [degreeOffice, tech]) {
      await expect(getRemodelJob(outsider, j.id)).rejects.toThrow("not found");
      await expect(updateRemodelJob(outsider, j.id, job())).rejects.toThrow("not found");
      await expect(createPurchaseOrder(outsider, j.id)).rejects.toThrow("not found");
      await expect(getPurchaseOrder(outsider, p.id)).rejects.toThrow("not found");
      await expect(savePurchaseOrder(outsider, p.id, po(), p.updatedAt)).rejects.toThrow("not found");
      await expect(deletePurchaseOrder(outsider, p.id)).rejects.toThrow("not found");
      await expect(listPurchaseOrders(outsider, { companyId: "bulldog" })).rejects.toThrow("access");
      await expect(listRemodelJobs(outsider, { companyId: "bulldog" })).rejects.toThrow("access");
      await expect(createRemodelJob(outsider, "bulldog", job())).rejects.toThrow("access");
    }
    await expect(deleteRemodelJob(bulldogOffice, j.id)).rejects.toThrow("Only the owner");
  });

  it("lists stay inside one company", async () => {
    const owner = await makeUser("owner", "owner@test.dev");
    const j = await createRemodelJob(owner, "bulldog", job());
    await createPurchaseOrder(owner, j.id);
    await createLead(owner, { customer: { name: "Degree Customer", phone: "513-555-0199" }, title: "AC", trade: "hvac" });
    expect(await listPurchaseOrders(owner, { companyId: "degree", filter: "all" })).toHaveLength(0);
    expect(await openJobsFor(owner, "degree")).toHaveLength(0);
    expect((await openJobsFor(owner, "bulldog")).map((x) => x.label)).toEqual(["Maple kitchen"]);
  });
});
