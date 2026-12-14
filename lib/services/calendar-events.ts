// Non-job events on Degree's calendar: meetings, training, time off, supply runs. Office people (runsService)
// create, change and delete them; everyone sees the ones they're on. Nothing is texted or sent to Google.

import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError, ValidationError, runsService, type Actor } from "./actor";
import { easternMidnight, easternYmd } from "./dispatch";

const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);
const TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export type CalendarEventInput = {
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  userIds: string[];
  location?: string;
  notes?: string;
};

function requireOffice(actor: Actor) {
  if (!runsService(actor)) throw new ForbiddenError("Only the office can change calendar events.");
}

function at(ymd: string, hhmm: string): Date {
  const m = TIME.exec(hhmm);
  if (!m) throw new ValidationError("Pick a start and end time.");
  return new Date(easternMidnight(ymd).getTime() + (Number(m[1]) * 60 + Number(m[2])) * 60_000);
}

export async function saveCalendarEvent(actor: Actor, eventId: string | null, input: CalendarEventInput) {
  requireOffice(actor);
  const title = input.title.trim();
  if (!title) throw new ValidationError("Give the event a name.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) throw new ValidationError("Pick a date.");
  const start = at(input.date, input.startTime);
  const end = at(input.date, input.endTime);
  if (end <= start) throw new ValidationError("The event must end after it starts.");
  const ids = [...new Set(input.userIds.filter(Boolean))];
  if (ids.length === 0) throw new ValidationError("Pick at least one person.");
  const found = await db.user.count({ where: { id: { in: ids }, active: true } });
  if (found !== ids.length) throw new ValidationError("Someone picked is no longer on the team.");
  const data = { title, start, end, userIds: ids, location: (input.location ?? "").trim(), notes: (input.notes ?? "").trim() };
  if (eventId) {
    const existing = await db.calendarEvent.findUnique({ where: { id: eventId } });
    if (!existing) throw new NotFoundError("Event not found.");
    return db.calendarEvent.update({ where: { id: eventId }, data });
  }
  return db.calendarEvent.create({ data: { ...data, createdByName: nameOf(actor) } });
}

export async function deleteCalendarEvent(actor: Actor, eventId: string) {
  requireOffice(actor);
  const existing = await db.calendarEvent.findUnique({ where: { id: eventId } });
  if (!existing) throw new NotFoundError("Event not found.");
  await db.calendarEvent.delete({ where: { id: eventId } });
}

/** One event for the edit page, with its date and times in Eastern for the form. */
export async function calendarEventForm(actor: Actor, eventId: string) {
  const ev = await db.calendarEvent.findUnique({ where: { id: eventId } });
  const me = actor.kind === "user" ? actor.id : null;
  if (!ev || (!runsService(actor) && !(me && ev.userIds.includes(me)))) throw new NotFoundError("Event not found.");
  const hhmm = (d: Date) => new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return { ...ev, date: easternYmd(ev.start), startTime: hhmm(ev.start), endTime: hhmm(ev.end) };
}

/** Events overlapping [from, to) that include any of these people. */
export function calendarEventsBetween(from: Date, to: Date, userIds: string[]) {
  return db.calendarEvent.findMany({
    where: { start: { lt: to }, end: { gt: from }, userIds: { hasSome: userIds } },
    orderBy: { start: "asc" },
  });
}
