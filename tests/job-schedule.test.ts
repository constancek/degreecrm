import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { deleteJobEvent, jobEvents, jobsToSchedule, saveJobEvent, scheduleEvents, scheduleUsers } from "@/lib/services/job-schedule";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const day = (extra: object = {}) => ({ type: "work" as const, title: "", startDate: "2026-12-15", endDate: "2026-12-17", startTime: "", endTime: "", crewIds: [] as string[], userId: null, notes: "", ...extra });

async function setup() {
  const owner = await makeUser("owner", "o@x.test");
  const customer = await db.customer.create({ data: { name: "Sam Sample" } });
  const job = await db.job.create({ data: { companyId: "bulldog", number: "BRG-1001", customerId: customer.id, title: "Hall bath", status: "scheduled", totalCents: 1_000_000, depositCents: 0 } });
  const crew = await db.worker.create({ data: { kind: "sub", firstName: "Ana", lastName: "Tile", phone: "+15135550111", companyIds: ["bulldog"], status: "approved" } });
  const degreeCrew = await db.worker.create({ data: { kind: "sub", firstName: "Dee", lastName: "Gree", phone: "+15135550112", companyIds: ["degree"], status: "approved" } });
  return { owner, job, crew, degreeCrew };
}

describe("job schedule", () => {
  it("puts days on the calendar, widens the job's dates, and filters", async () => {
    const { owner, job, crew, degreeCrew } = await setup();
    expect((await jobsToSchedule(owner, "bulldog")).map((j) => j.id)).toEqual([job.id]);

    const ev = await saveJobEvent(owner, job.id, null, day({ crewIds: [crew.id, crew.id], userId: owner.id, title: "Tile" }));
    expect(ev.crewIds).toEqual([crew.id]);
    await saveJobEvent(owner, job.id, null, day({ type: "inspection", startDate: "2026-12-18", endDate: "2026-12-18", startTime: "09:00", endTime: "10:00" }));
    expect(await db.job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ startDate: "2026-12-15", endDate: "2026-12-18" });
    expect(await jobsToSchedule(owner, "bulldog")).toHaveLength(0);

    // A shorter edit never shrinks the job's planned dates.
    await saveJobEvent(owner, job.id, ev.id, day({ startDate: "2026-12-16", endDate: "2026-12-16", crewIds: [crew.id] }));
    expect(await db.job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ startDate: "2026-12-15", endDate: "2026-12-18" });

    const week = await scheduleEvents(owner, "bulldog", { from: "2026-12-13", to: "2026-12-19" });
    expect(week.map((e) => [e.type, e.startDate, e.crew])).toEqual([["work", "2026-12-16", ["Ana Tile"]], ["inspection", "2026-12-18", []]]);
    expect(await scheduleEvents(owner, "bulldog", { from: "2026-12-13", to: "2026-12-19", crewId: crew.id })).toHaveLength(1);
    expect(await scheduleEvents(owner, "bulldog", { from: "2026-12-13", to: "2026-12-19", type: "inspection" })).toHaveLength(1);
    expect(await scheduleEvents(owner, "bulldog", { from: "2026-12-20", to: "2026-12-26" })).toHaveLength(0);
    // Spanning: a 3-day item shows in a range that only touches its middle.
    await saveJobEvent(owner, job.id, null, day({ startDate: "2026-12-28", endDate: "2027-01-04" }));
    expect(await scheduleEvents(owner, "bulldog", { from: "2027-01-01", to: "2027-01-01" })).toHaveLength(1);

    await expect(saveJobEvent(owner, job.id, null, day({ crewIds: [degreeCrew.id] }))).rejects.toThrow(/crew who work for this company/);
    await expect(saveJobEvent(owner, job.id, null, day({ endDate: "2026-12-01" }))).rejects.toThrow(/can't be before/);
    await expect(saveJobEvent(owner, job.id, null, day({ startDate: "2026-12-15", endDate: "2026-12-15", startTime: "10:00", endTime: "09:00" }))).rejects.toThrow(/after the start/);

    await deleteJobEvent(owner, ev.id);
    expect(await jobEvents(owner, job.id)).toHaveLength(2);
    expect((await db.activity.findMany({ where: { jobId: job.id, type: "job_scheduled" } })).length).toBe(5);
  });

  it("stays inside the company", async () => {
    const { job } = await setup();
    await makeUser("owner", "o2@x.test").then((u) => db.user.update({ where: { id: u.id }, data: { active: false } }));
    const degreeOnly = await makeUser("office", "d@x.test", ["degree"]);
    await expect(saveJobEvent(degreeOnly, job.id, null, day())).rejects.toThrow(/not found/);
    await expect(scheduleEvents(degreeOnly, "bulldog", { from: "2026-12-01", to: "2026-12-31" })).rejects.toThrow();
    const bulldogOffice = await makeUser("office", "b@x.test", ["bulldog"]);
    // The owner and Bulldog's office staff; not the Degree-only person.
    expect((await scheduleUsers(bulldogOffice, "bulldog")).map((u) => u.name).sort()).toEqual(["b", "o"]);
  });
});
