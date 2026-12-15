// Phase 7 part 3: Bulldog's recurring jobs: the dates, making the next job once, carrying the team over, changing and stopping.

import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { serviceDate } from "@/lib/job-repeat";
import { addDays } from "@/lib/repeat";
import { saveCrew, setJobTeam } from "@/lib/services/crews";
import { easternYmd } from "@/lib/services/dispatch";
import { jobRepeat, runRecurringJobs, setJobRepeat, stopJobRepeat } from "@/lib/services/recurring-jobs";
import { createRemodelJob, setRemodelStatus } from "@/lib/services/remodel-jobs";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const noon = (ymd: string) => new Date(`${ymd}T17:00:00Z`);
const today = easternYmd(new Date());
const first = addDays(today, 10);
const input = (extra: object = {}) => ({
  title: "Gutter cleaning", customerName: "Gia Sample", customerPhone: "", customerEmail: "", street: "9 Pine", city: "Mason", state: "OH", zip: "",
  status: "scheduled" as const, contractCents: 30_000, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "Back gate", ...extra,
});
const rule = (extra: object = {}) => ({ frequency: "weekly" as const, firstOn: first, endsOn: "", priceCents: 25_000, leadDays: 3, ...extra });

describe("service dates", () => {
  it("counts every frequency from the first service", () => {
    const on = (f: string, n = 1) => serviceDate("2031-01-31", f, n);
    expect(on("weekly")).toBe("2031-02-07");
    expect(on("every10days")).toBe("2031-02-10");
    expect(on("biweekly")).toBe("2031-02-14");
    expect(on("every3weeks")).toBe("2031-02-21");
    expect(on("every6weeks")).toBe("2031-03-14");
    expect(on("every8weeks")).toBe("2031-03-28");
    expect(on("monthly")).toBe("2031-02-28");
    expect(on("monthly", 2)).toBe("2031-03-31");
    expect(on("quarterly")).toBe("2031-04-30");
    expect(on("annually")).toBe("2032-01-31");
    expect(on("weekly", 0)).toBe("2031-01-31");
  });
});

describe("making the next jobs", () => {
  it("makes each service once, a few days ahead, with the same people, address and labels", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const crew = await saveCrew(owner, "bulldog", null, { name: "Gutters", color: "teal" });
    const job = await createRemodelJob(owner, "bulldog", input());
    await setJobTeam(owner, job.id, { projectManagerId: owner.id, crewId: crew.id });
    await db.jobTask.create({ data: { jobId: job.id, title: "Check downspouts", sortOrder: 0, doneAt: new Date() } });
    await setJobRepeat(owner, job.id, rule());
    expect((await db.job.findUniqueOrThrow({ where: { id: job.id } })).startDate).toBe(first); // this job is the first service
    const second = addDays(first, 7);
    expect(await jobRepeat(owner, job.id)).toMatchObject({ active: true, nextOn: second });

    expect(await runRecurringJobs(noon(addDays(second, -4)))).toBe(0); // too early
    const both = await Promise.all([runRecurringJobs(noon(addDays(second, -3))), runRecurringJobs(noon(addDays(second, -3)))]);
    expect(both.sort()).toEqual([0, 1]); // two ticks at once still make one
    expect(await runRecurringJobs(noon(second))).toBe(0);

    const made = await db.job.findFirstOrThrow({ where: { recurringId: { not: null }, id: { not: job.id } }, include: { tasks: true } });
    expect(made).toMatchObject({ title: "Gutter cleaning", status: "scheduled", startDate: second, totalCents: 25_000, notes: "Back gate", crewId: crew.id, assignedToId: owner.id, propertyId: job.propertyId, customerId: job.customerId, stageKey: "scheduled" });
    expect(made.number).not.toBe(job.number);
    expect(made.tasks).toMatchObject([{ title: "Check downspouts", doneAt: null }]);
    expect((await jobRepeat(owner, made.id))!.jobs.map((j) => j.id)).toEqual([job.id, made.id]);
  });

  it("stops at the last day, when asked, and when every job of the series is cancelled", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const a = await createRemodelJob(owner, "bulldog", input());
    await setJobRepeat(owner, a.id, rule({ endsOn: addDays(first, 8) }));
    expect(await runRecurringJobs(noon(addDays(first, 7)))).toBe(1);
    expect(await runRecurringJobs(noon(addDays(first, 30)))).toBe(0);
    expect(await jobRepeat(owner, a.id)).toMatchObject({ active: false, nextOn: null });

    const b = await createRemodelJob(owner, "bulldog", input({ title: "Mow" }));
    await setJobRepeat(owner, b.id, rule());
    await stopJobRepeat(owner, b.id);
    expect(await runRecurringJobs(noon(addDays(first, 30)))).toBe(0);
    await expect(stopJobRepeat(owner, b.id)).rejects.toThrow(/doesn't repeat/);

    const c = await createRemodelJob(owner, "bulldog", input({ title: "Seal" }));
    await setJobRepeat(owner, c.id, rule());
    await setRemodelStatus(owner, c.id, "cancelled");
    expect(await runRecurringJobs(noon(addDays(first, 7)))).toBe(0);
    expect(await jobRepeat(owner, c.id)).toMatchObject({ active: false });
  });

  it("a changed rule applies to later services only, and never makes jobs for the past", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const job = await createRemodelJob(owner, "bulldog", input());
    const old = addDays(today, -100);
    await setJobRepeat(owner, job.id, rule({ firstOn: old }));
    const next = (await jobRepeat(owner, job.id))!.nextOn!;
    expect(next > today && next <= addDays(today, 7)).toBe(true);
    await setJobRepeat(owner, job.id, rule({ firstOn: old, frequency: "annually" }));
    expect((await jobRepeat(owner, job.id))!.nextOn).toBe(serviceDate(old, "annually", 1));
    expect(await db.recurringJob.count()).toBe(1);
  });

  it("checks who and what", async () => {
    const owner = await makeUser("owner", "owner@x.test");
    const degree = await makeUser("office", "deg@x.test", ["degree"]);
    const job = await createRemodelJob(owner, "bulldog", input());
    await expect(setJobRepeat(degree, job.id, rule())).rejects.toThrow(/not found/i);
    await expect(setJobRepeat(owner, job.id, rule({ endsOn: addDays(first, -1) }))).rejects.toThrow(/before the first/);
    await expect(setJobRepeat(owner, job.id, rule({ endsOn: addDays(first, 2) }))).rejects.toThrow(/No service/);
    await expect(setJobRepeat(owner, job.id, rule({ frequency: "hourly" }))).rejects.toThrow();
  });
});
