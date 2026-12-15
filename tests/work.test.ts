// Work logs, job costs, crew payments, 1099 totals, checklists.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { csv } from "@/lib/csv";
import { addWorker, askForChanges, getCrewMember, sendNewLink, setWorkerActive, updateWorker, type WorkerInput } from "@/lib/services/crew";
import { setLaborBurden } from "@/lib/services/costing-settings";
import { createPurchaseOrder, savePurchaseOrder } from "@/lib/services/purchase-orders";
import { createRemodelJob, deleteRemodelJob } from "@/lib/services/remodel-jobs";
import { addExpense, addTask, applyChecklist, deleteCrewPayment, deleteWork, jobCosts, listTasks, logWork, recordCrewPayment, saveChecklistTemplate, setTaskDone, unpaidWork, yearTotals, type PaymentInput, type WorkInput } from "@/lib/services/work";
import type { StaffActor } from "@/lib/session";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const worker = (over: Partial<WorkerInput> = {}): WorkerInput => ({ kind: "day_laborer", firstName: "Sam", lastName: "Rivera", phone: "5135550177", email: "", trade: "", payType: "day", payRateCents: 20_000, companyIds: ["bulldog"], notes: "", ...over });
const work = (workerId: string, over: Partial<WorkInput> = {}): WorkInput => ({ workerId, date: "2026-12-01", payType: "day", qty: 1, rateCents: 20_000, note: "", ...over });
const pay = (workerId: string, over: Partial<PaymentInput> = {}): PaymentInput => ({ workerId, entryIds: [], amountCents: 0, paidOn: "2026-12-05", method: "zelle", reference: "", note: "", ...over });
async function setup() {
  const owner = await makeUser("owner", "o@x.test");
  const { worker: sam } = await addWorker(owner, worker(), { sendText: false });
  const job = await newJob(owner);
  return { owner, sam, job };
}
const newJob = (owner: StaffActor) =>
  createRemodelJob(owner, "bulldog", { title: "Maple kitchen", customerName: "", customerPhone: "", customerEmail: "", street: "", city: "", state: "", zip: "", status: "in_progress", contractCents: 1_000_000, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" });

describe("job costs", () => {
  it("adds up materials, crew and other costs against the price", async () => {
    const { owner, sam, job } = await setup();
    await logWork(owner, job.id, work(sam.id, { qty: 1.5 }));
    await logWork(owner, job.id, work(sam.id, { payType: "hourly", qty: 6.25, rateCents: 2_550 }));
    await logWork(owner, job.id, work(sam.id, { payType: "job", qty: 0, rateCents: 100_000 }));
    await addExpense(owner, job.id, { date: "2026-12-02", category: "permit", vendor: "City", note: "", amountCents: 12_345 });
    const po = await createPurchaseOrder(owner, job.id);
    await savePurchaseOrder(owner, po.id, { vendor: "", status: "ordered", orderedOn: "", expectedOn: "", receivedOn: "", taxCents: 0, deliveryCents: 0, paid: false, paidOn: "", paidMethod: "", vendorRef: "", notes: "", items: [{ description: "Tile", location: "", qty: 2, unit: "box", unitCents: 5_000, status: "ordered" }] }, po.updatedAt);
    const c = await jobCosts(owner, job.id);
    const labor = 30_000 + 15_938 + 100_000;
    expect(c).toMatchObject({ priceCents: 1_000_000, materialsCents: 10_000, laborCents: labor, otherCents: 12_345, costCents: labor + 22_345, profitCents: 1_000_000 - labor - 22_345, unpaidLaborCents: labor });
    expect(c.marginPercent).toBe(83);
  });

  it("refuses bad entries and people from another company", async () => {
    const { owner, sam, job } = await setup();
    const { worker: other } = await addWorker(owner, worker({ phone: "5135550178", companyIds: ["degree"] }), { sendText: false });
    await expect(logWork(owner, job.id, work(other.id))).rejects.toThrow(/this company's crew/);
    await expect(logWork(owner, job.id, work(sam.id, { qty: 0 }))).rejects.toThrow(/how many days/);
    await expect(logWork(owner, job.id, work(sam.id, { payType: "hourly", qty: 25 }))).rejects.toThrow(/24 hours/);
    await expect(logWork(owner, job.id, work(sam.id, { date: "2026-02-31" }))).rejects.toThrow(/Pick a date/);
    await expect(logWork(owner, job.id, work(sam.id, { rateCents: 0 }))).rejects.toThrow(/Enter an amount/);
    const degreeOffice = await makeUser("office", "d@x.test", ["degree"]);
    const tech = await makeUser("tech", "t@x.test");
    for (const who of [degreeOffice, tech]) {
      await expect(logWork(who, job.id, work(sam.id))).rejects.toThrow(/not found/i);
      await expect(jobCosts(who, job.id)).rejects.toThrow(/not found/i);
      await expect(unpaidWork(who, "bulldog")).rejects.toThrow(/access/);
      await expect(listTasks(who, job.id)).rejects.toThrow(/not found/i);
    }
    await setWorkerActive(owner, sam.id, false);
    await expect(logWork(owner, job.id, work(sam.id))).rejects.toThrow(/this company's crew/);
  });
});

describe("employees", () => {
  it("need no paperwork, cost wage plus burden, and stay out of crew payments", async () => {
    const { owner, sam, job } = await setup();
    const office = await makeUser("office", "b@x.test", ["bulldog"]);
    await expect(setLaborBurden(office, "bulldog", 10)).rejects.toThrow(/owner/);
    await expect(setLaborBurden(owner, "bulldog", 101)).rejects.toThrow(/0 to 100/);
    await setLaborBurden(owner, "bulldog", 12.5);

    const input = worker({ kind: "employee", firstName: "Eve", phone: "5135550179", payType: "hourly", payRateCents: 3_000 });
    await expect(addWorker(owner, { ...input, payType: "job" }, { sendText: false })).rejects.toThrow(/hour or day/);
    const { worker: eve, link } = await addWorker(owner, input, { sendText: true });
    expect(link).toBe("");
    expect(eve.status).toBe("approved");
    expect(await db.workerInvite.count({ where: { workerId: eve.id } })).toBe(0);
    expect((await getCrewMember(owner, eve.id)).required).toEqual([]);
    await expect(sendNewLink(owner, eve.id, { sendText: false })).rejects.toThrow(/paperwork/);
    await expect(askForChanges(owner, eve.id, "Fix it", { sendText: false })).rejects.toThrow(/paperwork/);
    await expect(updateWorker(owner, eve.id, { ...input, kind: "sub" })).rejects.toThrow(/add them again/);

    const hours = await logWork(owner, job.id, work(eve.id, { payType: "hourly", qty: 8, rateCents: 3_000 }));
    expect(hours.amountCents).toBe(27_000); // 8 x $30 + 12.5%
    await logWork(owner, job.id, work(sam.id)); // a contractor has no burden
    // A later change doesn't touch hours already logged.
    await setLaborBurden(owner, "bulldog", 50);
    const c = await jobCosts(owner, job.id);
    expect(c).toMatchObject({ laborCents: 47_000, unpaidLaborCents: 20_000 });
    expect(c.work.find((w) => w.workerId === eve.id)).toMatchObject({ line: "8 hours at $30 + 12.5% burden", payroll: true });
    expect(JSON.stringify(await unpaidWork(owner, "bulldog"))).not.toContain("Eve");
    await expect(recordCrewPayment(owner, "bulldog", pay(eve.id, { entryIds: [hours.id] }))).rejects.toThrow(/payroll/);
  });
});

describe("paying", () => {
  it("pays picked work once, and deleting the payment frees it", async () => {
    const { owner, sam, job } = await setup();
    const a = await logWork(owner, job.id, work(sam.id));
    const b = await logWork(owner, job.id, work(sam.id, { date: "2026-12-02", qty: 2 }));
    const p = await recordCrewPayment(owner, "bulldog", pay(sam.id, { entryIds: [a.id, a.id], amountCents: 999 }));
    expect(p.amountCents).toBe(20_000); // the work decides the amount, not what was typed
    expect((await unpaidWork(owner, "bulldog"))[0]).toMatchObject({ totalCents: 40_000, entries: [{ id: b.id }] });
    await expect(recordCrewPayment(owner, "bulldog", pay(sam.id, { entryIds: [a.id, b.id] }))).rejects.toThrow(/already paid/);
    expect(await db.crewPayment.count()).toBe(1); // nothing half-saved
    await expect(deleteWork(owner, a.id)).rejects.toThrow(/already paid/);
    await expect(deleteRemodelJob(owner, job.id)).rejects.toThrow(/crew work logged/);
    await deleteCrewPayment(owner, p.id);
    expect((await unpaidWork(owner, "bulldog"))[0]!.totalCents).toBe(60_000);
    await deleteWork(owner, a.id);
    expect((await jobCosts(owner, job.id)).laborCents).toBe(40_000);
  });

  it("two payments at the same moment can't both take the same work", async () => {
    const { owner, sam, job } = await setup();
    const a = await logWork(owner, job.id, work(sam.id));
    const r = await Promise.allSettled([1, 2, 3].map(() => recordCrewPayment(owner, "bulldog", pay(sam.id, { entryIds: [a.id] }))));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await db.crewPayment.count()).toBe(1);
  });

  it("only the owner pays; no future dates; no empty payments; nobody else's work", async () => {
    const { owner, sam, job } = await setup();
    const office = await makeUser("office", "b@x.test", ["bulldog"]);
    const a = await logWork(office, job.id, work(sam.id));
    await expect(recordCrewPayment(office, "bulldog", pay(sam.id, { entryIds: [a.id] }))).rejects.toThrow(/Only the owner/);
    await expect(recordCrewPayment(owner, "bulldog", pay(sam.id, { entryIds: [a.id], paidOn: "2999-01-01" }))).rejects.toThrow(/future/);
    await expect(recordCrewPayment(owner, "bulldog", pay(sam.id))).rejects.toThrow(/Pick the work/);
    const { worker: ana } = await addWorker(owner, worker({ firstName: "Ana", phone: "5135550179" }), { sendText: false });
    await expect(recordCrewPayment(owner, "bulldog", pay(ana.id, { entryIds: [a.id] }))).rejects.toThrow(/already paid or changed/);
    await expect(recordCrewPayment(owner, "degree", pay(sam.id, { amountCents: 100 }))).rejects.toThrow(/this company's crew/);
  });

  it("totals the year for 1099s: $600 for 2025, $2,000 for 2026, not corporations", async () => {
    const { owner, sam } = await setup();
    await recordCrewPayment(owner, "bulldog", pay(sam.id, { amountCents: 199_999, paidOn: "2026-01-01" }));
    await recordCrewPayment(owner, "bulldog", pay(sam.id, { amountCents: 60_000, paidOn: "2025-12-31" }));
    expect(await yearTotals(owner, "bulldog", 2026)).toMatchObject([{ totalCents: 199_999, needs1099: false, w9: null }]);
    expect(await yearTotals(owner, "bulldog", 2025)).toMatchObject([{ totalCents: 60_000, needs1099: true }]);
    await recordCrewPayment(owner, "bulldog", pay(sam.id, { amountCents: 1, paidOn: "2026-06-01" }));
    expect((await yearTotals(owner, "bulldog", 2026))[0]!.needs1099).toBe(true);
    await db.workerW9.create({ data: { workerId: sam.id, legalName: "Sam Inc", taxClass: "llc", llcClass: "S", street: "", city: "", state: "", zip: "", tinType: "ein", tinEnc: "x", tinLast4: "1234", signatureName: "Sam" } });
    const [t] = await yearTotals(owner, "bulldog", 2026);
    expect(t).toMatchObject({ needs1099: false, corporation: true });
    expect(JSON.stringify(t)).not.toContain("tinEnc");
  });
});

describe("checklists", () => {
  it("adds saved items once, in order, and tracks who finished what", async () => {
    const { owner, job } = await setup();
    await addTask(owner, job.id, { title: "Pull permit", dueOn: "2026-12-20" });
    const t = (await saveChecklistTemplate(owner, "bulldog", { name: "Kitchen", text: "- Pull permit\n2. Demo\n\n* 2x4 framing\n" }))!;
    expect(t.items).toEqual(["Pull permit", "Demo", "2x4 framing"]);
    await applyChecklist(owner, job.id, t.id);
    await applyChecklist(owner, job.id, t.id);
    const tasks = await listTasks(owner, job.id);
    expect(tasks.map((x) => x.title)).toEqual(["Pull permit", "Demo", "2x4 framing"]);
    await setTaskDone(owner, tasks[1]!.id, true);
    expect((await listTasks(owner, job.id))[1]).toMatchObject({ doneByName: "o" });
    const degreeOffice = await makeUser("office", "d@x.test", ["degree"]);
    await expect(setTaskDone(degreeOffice, tasks[0]!.id, true)).rejects.toThrow();
    await expect(saveChecklistTemplate(degreeOffice, "degree", { id: t.id, name: "Mine", text: "x" })).rejects.toThrow(/not found/i);
  });
});

it("csv quotes text and defuses formulas", () => {
  expect(csv([['A "b", c', "=HYPERLINK(1)", "-5.00", 3]])).toBe('﻿"A ""b"", c",\'=HYPERLINK(1),-5.00,3\r\n');
});
