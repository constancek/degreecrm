// Time clock: staff who sign in clock in and out (Today page, Timesheets page). The owner sees everyone's week,
// corrects a missed clock-out, adds or deletes an entry, and downloads the week as CSV. Nothing is paid or sent:
// it's a record of hours. Hours count on the Eastern day an entry starts.

import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, type Actor } from "./actor";
import { addDaysYmd, easternMidnight, easternYmd } from "./dispatch";

const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;
const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);

function me(actor: Actor): string {
  if (actor.kind !== "user") throw new ForbiddenError("Only people clock in");
  return actor.id;
}

export function currentEntry(actor: Actor) {
  return db.timeEntry.findFirst({ where: { userId: me(actor), end: null }, orderBy: { start: "desc" } });
}

export async function clockIn(actor: Actor, now = new Date()) {
  const userId = me(actor);
  const open = await db.timeEntry.findFirst({ where: { userId, end: null } });
  if (open) throw new ValidationError("You're already on the clock.");
  return db.timeEntry.create({ data: { userId, start: now } });
}

export async function clockOut(actor: Actor, note = "", now = new Date()) {
  const userId = me(actor);
  const open = await db.timeEntry.findFirst({ where: { userId, end: null }, orderBy: { start: "desc" } });
  if (!open) throw new ValidationError("You're not on the clock.");
  const end = now < open.start ? open.start : now;
  return db.timeEntry.update({ where: { id: open.id }, data: { end, note: note.trim() || open.note } });
}

/** Sunday of the week holding this Eastern day. */
export function weekStart(ymd: string): string {
  const dow = new Date(`${ymd}T12:00:00Z`).getUTCDay();
  return addDaysYmd(ymd, -dow);
}

function minutesOf(e: { start: Date; end: Date | null }, now: Date) {
  return Math.max(0, Math.round(((e.end ?? now).getTime() - e.start.getTime()) / 60_000));
}

/**
 * A week of hours. The owner sees everyone who signed in (or one person); anyone else sees only themselves.
 * Open entries count up to now.
 */
export async function timesheet(actor: Actor, opts: { week: string; userId?: string | null }, now = new Date()) {
  const self = me(actor);
  const owner = isOwner(actor);
  const only = owner ? opts.userId || null : self;
  const first = weekStart(opts.week);
  const days = Array.from({ length: 7 }, (_, i) => addDaysYmd(first, i));
  const from = easternMidnight(first);
  const to = easternMidnight(addDaysYmd(first, 7));
  const entries = await db.timeEntry.findMany({
    where: { start: { gte: from, lt: to }, ...(only ? { userId: only } : {}) },
    orderBy: { start: "asc" },
    include: { user: { select: { id: true, name: true } } },
  });
  const people = new Map<string, { userId: string; name: string; days: Record<string, number>; totalMinutes: number; open: boolean }>();
  if (only) {
    const u = await db.user.findUnique({ where: { id: only }, select: { id: true, name: true } });
    if (!u) throw new NotFoundError("Person not found");
    people.set(u.id, { userId: u.id, name: u.name, days: Object.fromEntries(days.map((d) => [d, 0])), totalMinutes: 0, open: false });
  }
  for (const e of entries) {
    let p = people.get(e.userId);
    if (!p) people.set(e.userId, (p = { userId: e.userId, name: e.user.name, days: Object.fromEntries(days.map((d) => [d, 0])), totalMinutes: 0, open: false }));
    const m = minutesOf(e, now);
    const day = easternYmd(e.start);
    p.days[day] = (p.days[day] ?? 0) + m;
    p.totalMinutes += m;
    if (!e.end) p.open = true;
  }
  return {
    week: first,
    days,
    people: [...people.values()].sort((a, b) => a.name.localeCompare(b.name)),
    entries: entries.map((e) => ({ id: e.id, userId: e.userId, name: e.user.name, start: e.start, end: e.end, note: e.note, editedByName: e.editedByName, minutes: minutesOf(e, now) })),
  };
}

export type TimeEntryInput = { userId: string; date: string; startTime: string; endTime: string; note?: string };

function at(ymd: string, hhmm: string, what: string): Date {
  const m = TIME.exec(hhmm);
  if (!m) throw new ValidationError(`Pick a ${what} time.`);
  return new Date(easternMidnight(ymd).getTime() + (Number(m[1]) * 60 + Number(m[2])) * 60_000);
}

/** Owner only: add an entry or correct one (a missed clock-out, a wrong time). An end before the start means past midnight. */
export async function saveTimeEntry(actor: Actor, entryId: string | null, input: TimeEntryInput) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change time entries.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new ValidationError("Pick a date.");
  const user = await db.user.findUnique({ where: { id: input.userId } });
  if (!user) throw new ValidationError("Pick who this is for.");
  const start = at(input.date, input.startTime, "start");
  let end = at(input.date, input.endTime, "end");
  if (end <= start) end = at(addDaysYmd(input.date, 1), input.endTime, "end");
  if (end.getTime() - start.getTime() > 24 * 3_600_000) throw new ValidationError("An entry can't be longer than a day.");
  const clash = await db.timeEntry.findFirst({
    where: { userId: input.userId, ...(entryId ? { id: { not: entryId } } : {}), start: { lt: end }, OR: [{ end: null }, { end: { gt: start } }] },
  });
  if (clash) throw new ValidationError("That overlaps another entry for the same person.");
  const data = { userId: input.userId, start, end, note: (input.note ?? "").trim(), editedByName: nameOf(actor) };
  if (entryId) {
    const existing = await db.timeEntry.findUnique({ where: { id: entryId } });
    if (!existing) throw new NotFoundError("Entry not found");
    return db.timeEntry.update({ where: { id: entryId }, data });
  }
  return db.timeEntry.create({ data });
}

export async function deleteTimeEntry(actor: Actor, entryId: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can delete time entries.");
  const existing = await db.timeEntry.findUnique({ where: { id: entryId } });
  if (!existing) throw new NotFoundError("Entry not found");
  await db.timeEntry.delete({ where: { id: entryId } });
}

const csvCell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
const HHMM = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false });

/** The week's entries as CSV: one row per entry, hours to two decimals. */
export async function timesheetCsv(actor: Actor, opts: { week: string; userId?: string | null }, now = new Date()) {
  const t = await timesheet(actor, opts, now);
  const rows = [["Person", "Date", "In", "Out", "Hours", "Note"]];
  for (const e of t.entries) {
    rows.push([e.name, easternYmd(e.start), HHMM.format(e.start), e.end ? HHMM.format(e.end) : "", (e.minutes / 60).toFixed(2), e.note]);
  }
  return rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
}
