import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deleteTask, dueTaskCount, saveTask, setTaskDone, taskList, taskRecords, tasksFor } from "@/lib/services/tasks";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const task = (extra: object = {}) => ({ title: "Call about tile", notes: "", dueOn: "", assignedToId: null, dealId: null, jobId: null, ...extra });

async function setup() {
  const owner = await makeUser("owner", "o@x.test");
  const office = await makeUser("office", "b@x.test", ["bulldog"]);
  const customer = await db.customer.create({ data: { name: "Sam Sample" } });
  const deal = await db.deal.create({ data: { companyId: "bulldog", customerId: customer.id, title: "Kitchen for Sam", stage: "warm" } });
  const job = await db.job.create({ data: { companyId: "bulldog", number: "BRG-1001", customerId: customer.id, title: "Hall bath", status: "scheduled", totalCents: 0, depositCents: 0 } });
  return { owner, office, customer, deal, job };
}

describe("tasks", () => {
  it("lists mine and everyone's, by due day, and ties tasks to deals and jobs", async () => {
    const { owner, office, customer, deal, job } = await setup();
    await saveTask(owner, "bulldog", null, task({ title: "Order tile", dueOn: "2026-12-10", assignedToId: office.id, jobId: job.id }));
    const t2 = await saveTask(owner, "bulldog", null, task({ title: "Send revised proposal", dueOn: "2026-12-20", assignedToId: owner.id, dealId: deal.id }));
    await saveTask(office, "bulldog", null, task({ title: "Anyone: tidy the yard sign" }));

    expect((await taskList(office, "bulldog", { who: "mine", status: "open" })).map((t) => t.title)).toEqual(["Order tile", "Anyone: tidy the yard sign"]);
    expect((await taskList(office, "bulldog", { who: "all", status: "open" })).map((t) => t.title)).toEqual(["Order tile", "Send revised proposal", "Anyone: tidy the yard sign"]);
    expect(await dueTaskCount(office, "bulldog", "2026-12-13")).toBe(1);
    expect((await db.task.findUniqueOrThrow({ where: { id: t2.id } })).customerId).toBe(customer.id);
    expect((await tasksFor(owner, { dealId: deal.id })).map((t) => t.title)).toEqual(["Send revised proposal"]);
    expect((await db.activity.findMany({ where: { dealId: deal.id, type: "task_added" } })).length).toBe(1);

    // Editing keeps what it's about; done goes to the Done list and the deal's history.
    await saveTask(office, "bulldog", t2.id, task({ title: "Send revised proposal v2", dealId: null, jobId: job.id }));
    expect(await db.task.findUniqueOrThrow({ where: { id: t2.id } })).toMatchObject({ title: "Send revised proposal v2", dealId: deal.id, jobId: null });
    await setTaskDone(office, t2.id, true);
    expect((await taskList(owner, "bulldog", { who: "all", status: "done" })).map((t) => [t.title, t.doneByName])).toEqual([["Send revised proposal v2", office.name]]);
    expect((await db.activity.findMany({ where: { dealId: deal.id, type: "task_done" } })).length).toBe(1);
    await setTaskDone(office, t2.id, false);
    expect((await taskList(owner, "bulldog", { who: "all", status: "done" }))).toHaveLength(0);
    await deleteTask(office, t2.id);
    expect(await tasksFor(owner, { dealId: deal.id })).toHaveLength(0);

    expect((await taskRecords(owner, "bulldog")).map((r) => r.label)).toEqual(["Deal: Kitchen for Sam", "Job BRG-1001: Hall bath"]);
  });

  it("stays inside the company", async () => {
    const { owner, deal } = await setup();
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    const t = await saveTask(owner, "bulldog", null, task());
    await expect(taskList(degreeOnly, "bulldog", { who: "all", status: "open" })).rejects.toThrow();
    await expect(setTaskDone(degreeOnly, t.id, true)).rejects.toThrow(/not found/);
    await expect(saveTask(owner, "bulldog", null, task({ assignedToId: degreeOnly.id }))).rejects.toThrow(/works for this company/);
    await expect(saveTask(owner, "degree", null, task({ dealId: deal.id }))).rejects.toThrow(/Deal not found/);
    await expect(saveTask(owner, "bulldog", null, task({ dueOn: "next week" }))).rejects.toThrow();
  });
});
