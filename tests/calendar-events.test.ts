import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { calendarItems } from "@/lib/services/calendar";
import { calendarEventForm, deleteCalendarEvent, saveCalendarEvent } from "@/lib/services/calendar-events";
import { easternMidnight } from "@/lib/services/dispatch";
import { makeUser, resetDb } from "./helpers";

beforeEach(resetDb);
afterAll(() => db.$disconnect());

describe("calendar events", () => {
  it("shows a non-job event on each person's calendar; only the office changes it", async () => {
    const owner = await makeUser("owner", "o@x.test");
    const tech = await makeUser("tech", "t1@x.test");
    const tech2 = await makeUser("tech", "t2@x.test");

    await expect(saveCalendarEvent(tech, null, { title: "x", date: "2026-12-15", startTime: "09:00", endTime: "10:00", userIds: [tech.id] })).rejects.toThrow(/office/);
    await expect(saveCalendarEvent(owner, null, { title: "Meeting", date: "2026-12-15", startTime: "10:00", endTime: "09:00", userIds: [tech.id] })).rejects.toThrow(/end after/);
    await expect(saveCalendarEvent(owner, null, { title: "Meeting", date: "2026-12-15", startTime: "09:00", endTime: "10:00", userIds: [] })).rejects.toThrow(/one person/);

    const ev = await saveCalendarEvent(owner, null, { title: "Safety training", date: "2026-12-15", startTime: "07:30", endTime: "09:00", userIds: [owner.id, tech.id], location: "Shop" });
    expect(ev.start.toISOString()).toBe("2026-12-15T12:30:00.000Z"); // 7:30 Eastern (EST)

    const range = { from: easternMidnight("2026-12-14"), to: easternMidnight("2026-12-17"), google: false };
    const all = await calendarItems(owner, { ...range, userIds: [owner.id, tech.id, tech2.id] });
    expect(all.items.filter((i) => i.type === "event").map((i) => i.userId).sort()).toEqual([owner.id, tech.id].sort());
    // A tech sees it on their own calendar; the other tech doesn't.
    expect((await calendarItems(tech, { ...range, userIds: [tech.id] })).items.map((i) => i.title)).toEqual(["Safety training"]);
    expect((await calendarItems(tech2, { ...range, userIds: [tech2.id] })).items).toEqual([]);
    await expect(calendarEventForm(tech2, ev.id)).rejects.toThrow(/not found/);
    expect(await calendarEventForm(tech, ev.id)).toMatchObject({ date: "2026-12-15", startTime: "07:30", endTime: "09:00" });

    await saveCalendarEvent(owner, ev.id, { title: "Safety training", date: "2026-12-16", startTime: "13:00", endTime: "14:00", userIds: [tech2.id] });
    expect((await calendarItems(tech2, { ...range, userIds: [tech2.id] })).items.map((i) => i.title)).toEqual(["Safety training"]);
    await expect(deleteCalendarEvent(tech2, ev.id)).rejects.toThrow(/office/);
    await deleteCalendarEvent(owner, ev.id);
    expect(await db.calendarEvent.count()).toBe(0);
  });
});
