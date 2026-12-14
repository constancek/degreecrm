import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { hoursLabel } from "@/lib/format";
import { clockIn, clockOut, currentEntry, deleteTimeEntry, saveTimeEntry, timesheet, timesheetCsv, weekStart } from "@/lib/services/time-clock";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

const t = (iso: string) => new Date(iso);

describe("time clock", () => {
  it("clocks in and out, adds up a week, and lets only the owner correct it", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const tech = await makeUser("tech", "t@x.test");
    const tech2 = await makeUser("tech", "t2@x.test");

    // Tue Dec 15 2026, 8:00 to 16:30 Eastern (EST = UTC-5).
    await clockIn(tech, t("2026-12-15T13:00:00Z"));
    await expect(clockIn(tech, t("2026-12-15T13:05:00Z"))).rejects.toThrow(/already on the clock/);
    expect(await currentEntry(tech)).toMatchObject({ end: null });
    await clockOut(tech, "Two stops", t("2026-12-15T21:30:00Z"));
    await expect(clockOut(tech, "", t("2026-12-15T22:00:00Z"))).rejects.toThrow(/not on the clock/);
    // Wed: clocked in, still on the clock at "now" (one hour in).
    await clockIn(tech, t("2026-12-16T13:00:00Z"));
    const now = t("2026-12-16T14:00:00Z");

    expect(weekStart("2026-12-16")).toBe("2026-12-13");
    const mine = await timesheet(tech, { week: "2026-12-16", userId: tech2.id }, now); // a tech can't look at someone else
    expect(mine.people.map((p) => p.name)).toEqual([tech.name]);
    expect(mine.people[0]!.days["2026-12-15"]).toBe(510);
    expect(mine.people[0]!.days["2026-12-16"]).toBe(60);
    expect(mine.people[0]).toMatchObject({ totalMinutes: 570, open: true });
    expect(hoursLabel(510)).toBe("8 h 30 min");

    // The owner fixes Wednesday (forgot to clock out) and adds Thursday for tech2, overnight.
    const wed = mine.entries.find((e) => !e.end)!;
    await expect(saveTimeEntry(tech, wed.id, { userId: tech.id, date: "2026-12-16", startTime: "08:00", endTime: "17:00" })).rejects.toThrow(/owner/);
    await saveTimeEntry(owner, wed.id, { userId: tech.id, date: "2026-12-16", startTime: "08:00", endTime: "17:00", note: "Forgot to clock out" });
    await saveTimeEntry(owner, null, { userId: tech2.id, date: "2026-12-17", startTime: "22:00", endTime: "02:00" });
    await expect(saveTimeEntry(owner, null, { userId: tech2.id, date: "2026-12-17", startTime: "23:00", endTime: "23:30" })).rejects.toThrow(/overlaps/);

    const all = await timesheet(owner, { week: "2026-12-13" }, now);
    expect(all.people.map((p) => [p.name, p.totalMinutes, p.open])).toEqual(
      [[tech.name, 510 + 540, false], [tech2.name, 240, false]].sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    );
    const csv = await timesheetCsv(owner, { week: "2026-12-13", userId: tech.id }, now);
    expect(csv.split("\n")[0]).toBe("Person,Date,In,Out,Hours,Note");
    expect(csv).toContain(`${tech.name},2026-12-16,08:00,17:00,9.00,Forgot to clock out`);

    await deleteTimeEntry(owner, wed.id);
    expect(await db.timeEntry.count({ where: { userId: tech.id } })).toBe(1);
  });
});
