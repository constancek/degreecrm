// Repeating dates (lib/repeat.ts) and repeating items on Bulldog's job schedule.

import { afterAll, beforeEach, expect, it } from "vitest";
import { db } from "@/lib/db";
import { addMonths, repeatDates } from "@/lib/repeat";
import { deleteJobEvent, jobEvents, saveJobEvent } from "@/lib/services/job-schedule";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

it("works out repeating dates", () => {
  expect(repeatDates("2026-12-14", "weekdays", "2026-12-22")).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-21", "2026-12-22"]);
  expect(repeatDates("2026-12-13", "weekdays", "2026-12-14")).toEqual(["2026-12-14"]);
  expect(repeatDates("2026-12-14", "every2weeks", "2027-01-11")).toEqual(["2026-12-14", "2026-12-28", "2027-01-11"]);
  // The 31st lands on the last day of shorter months, then goes back to the 31st.
  expect(repeatDates("2027-01-31", "monthly", "2027-05-31")).toEqual(["2027-01-31", "2027-02-28", "2027-03-31", "2027-04-30", "2027-05-31"]);
  expect(repeatDates("2028-02-29", "yearly", "2030-03-01")).toEqual(["2028-02-29", "2029-02-28", "2030-02-28"]);
  expect(repeatDates("2026-12-01", "every3months", "2027-12-01")).toHaveLength(5);
  expect(repeatDates("2026-01-01", "daily", "2026-12-31", 10)).toHaveLength(10);
  expect(addMonths("2026-12-15", 12)).toBe("2027-12-15");
});

it("a schedule item can repeat; the rest of a repeat comes off at once", async () => {
  const owner = await makeUser("owner", "o@x.test");
  const customer = await db.customer.create({ data: { name: "Sam Sample" } });
  const job = await db.job.create({ data: { companyId: "bulldog", number: "BRG-1001", customerId: customer.id, title: "Hall bath", status: "scheduled", totalCents: 0, depositCents: 0 } });
  const day = { type: "meeting" as const, title: "Site meeting", startDate: "2026-12-14", endDate: "2026-12-14", startTime: "08:00", endTime: "09:00", crewIds: [], userId: null, notes: "" };

  await expect(saveJobEvent(owner, job.id, null, day, { rule: "weekly", until: "" })).rejects.toThrow(/day the repeat ends/);
  await expect(saveJobEvent(owner, job.id, null, day, { rule: "weekly", until: "2026-12-14" })).rejects.toThrow(/after the first day/);
  await expect(saveJobEvent(owner, job.id, null, day, { rule: "daily", until: "2027-12-15" })).rejects.toThrow(/up to a year/);
  await expect(saveJobEvent(owner, job.id, null, day, { rule: "daily", until: "2027-06-01" })).rejects.toThrow(/more than 100/);

  await saveJobEvent(owner, job.id, null, day, { rule: "weekly", until: "2027-01-04" });
  const list = await jobEvents(owner, job.id);
  expect(list.map((e) => e.startDate)).toEqual(["2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04"]);
  expect(new Set(list.map((e) => e.seriesId)).size).toBe(1);
  expect(await db.job.findUniqueOrThrow({ where: { id: job.id } })).toMatchObject({ startDate: "2026-12-14", endDate: "2027-01-04" });
  expect((await db.activity.findFirstOrThrow({ where: { jobId: job.id } })).body).toContain("every week until 2027-01-04 (4 times)");

  // Editing one changes only that one.
  await saveJobEvent(owner, job.id, list[1]!.id, { ...day, startDate: "2026-12-22", endDate: "2026-12-22" });
  await deleteJobEvent(owner, list[2]!.id, { andLater: true });
  expect((await jobEvents(owner, job.id)).map((e) => e.startDate)).toEqual(["2026-12-14", "2026-12-22"]);
  // A single item never repeats.
  const one = await saveJobEvent(owner, job.id, null, { ...day, startDate: "2027-02-01", endDate: "2027-02-01" });
  expect(one.seriesId).toBeNull();
});
