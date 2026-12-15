// Double-booking check for Bulldog appointments and schedule items. Warns; the office can save anyway.
// Looks at the same salesperson / office person and the same crew members across: Bulldog appointments, Bulldog
// schedule items, Degree visits and calendar events, and each person's Google Calendar busy time.

import { db } from "@/lib/db";
import { addDaysYmd, easternMidnight } from "./dispatch";
import { calendarEventsBetween } from "./calendar-events";
import { personEvents } from "./google-calendars";

export type Interval = { start: Date; end: Date };
type JobEventTimes = { startDate: string; endDate: string; startTime: string; endTime: string };

const MAX_DAYS = 62;
const HOUR = 3_600_000;
const at = (ymd: string, hhmm: string) => {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return new Date(easternMidnight(ymd).getTime() + (h * 60 + m) * 60_000);
};

/** The times a schedule item takes: each of its days, the same hours each day (or the whole day). */
export function jobEventIntervals(e: JobEventTimes): Interval[] {
  const out: Interval[] = [];
  let d = e.startDate;
  for (let i = 0; d <= e.endDate && i < MAX_DAYS; i++, d = addDaysYmd(d, 1)) {
    if (!e.startTime) out.push({ start: easternMidnight(d), end: easternMidnight(addDaysYmd(d, 1)) });
    else {
      const start = at(d, e.startTime);
      const end = e.endTime && e.endTime > e.startTime ? at(d, e.endTime) : new Date(start.getTime() + HOUR);
      out.push({ start, end });
    }
  }
  return out;
}

export const appointmentInterval = (a: { appointmentAt: Date; appointmentEnd: Date | null }): Interval => ({ start: a.appointmentAt, end: a.appointmentEnd ?? new Date(a.appointmentAt.getTime() + HOUR) });

const overlaps = (a: Interval, b: Interval) => a.start < b.end && b.start < a.end;
const anyOverlap = (as: Interval[], b: Interval) => as.some((a) => overlaps(a, b));

const WHEN = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", month: "short", day: "numeric" });
const TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
function when(i: Interval) {
  const allDay = i.end.getTime() - i.start.getTime() >= 23 * HOUR && TIME.format(i.start) === "12:00 AM";
  return allDay ? `${DAY.format(i.start)}, all day` : `${WHEN.format(i.start)}–${TIME.format(i.end)}`;
}

export type ConflictCheck = {
  intervals: Interval[];
  userIds: string[];
  crewIds: string[];
  ignore?: { jobEventIds?: string[]; dealId?: string; appointmentId?: string };
};

/** Plain sentences, one per clash, e.g. "Sam Lee: Deck estimate (Pat Doe), Tue, Jan 12, 2:00 PM–3:00 PM". */
export async function findConflicts(check: ConflictCheck): Promise<string[]> {
  const intervals = check.intervals.filter((i) => i.end > i.start);
  const userIds = [...new Set(check.userIds.filter(Boolean))];
  const crewIds = [...new Set(check.crewIds.filter(Boolean))];
  if (!intervals.length || (!userIds.length && !crewIds.length)) return [];
  const from = new Date(Math.min(...intervals.map((i) => i.start.getTime())));
  const to = new Date(Math.max(...intervals.map((i) => i.end.getTime())));
  const fromYmd = addDaysYmd(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(from), -1);
  const toYmd = addDaysYmd(new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(to), 1);

  const [users, crew] = await Promise.all([
    db.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true, googleRefreshToken: true, googleCalendarIds: true } }),
    db.worker.findMany({ where: { id: { in: crewIds } }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  const userName = new Map(users.map((u) => [u.id, u.name]));
  const crewName = new Map(crew.map((w) => [w.id, `${w.firstName} ${w.lastName}`.trim()]));
  const out: string[] = [];
  const add = (who: string, what: string, i: Interval) => out.push(`${who}: ${what}, ${when(i)}`);

  const [appointments, events, visits, meetings, appts] = await Promise.all([
    userIds.length
      ? db.deal.findMany({
          where: { appointmentUserId: { in: userIds }, appointmentAt: { lt: to, gt: new Date(from.getTime() - 24 * HOUR) }, ...(check.ignore?.dealId ? { NOT: { id: check.ignore.dealId } } : {}) },
          select: { id: true, title: true, appointmentAt: true, appointmentEnd: true, appointmentUserId: true, appointmentType: true, customer: { select: { name: true } } },
        })
      : [],
    db.jobEvent.findMany({
      where: {
        startDate: { lte: toYmd },
        endDate: { gte: fromYmd },
        OR: [...(userIds.length ? [{ userId: { in: userIds } }] : []), ...(crewIds.length ? [{ crewIds: { hasSome: crewIds } }] : [])],
        ...(check.ignore?.jobEventIds?.length ? { NOT: { id: { in: check.ignore.jobEventIds } } } : {}),
      },
      select: { id: true, title: true, type: true, startDate: true, endDate: true, startTime: true, endTime: true, userId: true, crewIds: true, job: { select: { number: true, title: true } } },
    }),
    userIds.length
      ? db.visit.findMany({
          where: { techId: { in: userIds }, status: { not: "cancelled" }, start: { lt: to }, end: { gt: from } },
          select: { start: true, end: true, techId: true, kind: true, lead: { select: { title: true, customer: { select: { name: true } } } } },
        })
      : [],
    userIds.length ? calendarEventsBetween(from, to, userIds) : [],
    userIds.length
      ? db.appointment.findMany({
          where: { userId: { in: userIds }, start: { lt: to }, end: { gt: from }, ...(check.ignore?.appointmentId ? { NOT: { id: check.ignore.appointmentId } } : {}) },
          select: { start: true, end: true, userId: true, type: true, customer: { select: { name: true } } },
        })
      : [],
  ]);

  for (const a of appointments) {
    const i = appointmentInterval({ appointmentAt: a.appointmentAt!, appointmentEnd: a.appointmentEnd });
    if (anyOverlap(intervals, i)) add(userName.get(a.appointmentUserId!) ?? "Salesperson", `${a.appointmentType || "Appointment"}, ${a.title} (${a.customer.name})`, i);
  }
  for (const a of appts) {
    const i = { start: a.start, end: a.end };
    if (anyOverlap(intervals, i)) add(userName.get(a.userId!) ?? "Someone", `${a.type} (${a.customer.name})`, i);
  }
  for (const e of events) {
    const hit = jobEventIntervals(e).find((i) => anyOverlap(intervals, i));
    if (!hit) continue;
    const what = `${e.title || e.job.title} (${e.job.number})`;
    if (e.userId && userIds.includes(e.userId)) add(userName.get(e.userId) ?? "Person in charge", what, hit);
    for (const c of e.crewIds.filter((c) => crewIds.includes(c))) add(crewName.get(c) ?? "Crew", what, hit);
  }
  for (const v of visits) {
    const i = { start: v.start, end: v.end };
    if (anyOverlap(intervals, i)) add(userName.get(v.techId!) ?? "Tech", `Degree ${v.kind === "job" ? "job" : "service call"}, ${v.lead.title} (${v.lead.customer.name})`, i);
  }
  for (const m of meetings) {
    const i = { start: m.start, end: m.end };
    if (!anyOverlap(intervals, i)) continue;
    for (const uid of m.userIds.filter((u) => userIds.includes(u))) add(userName.get(uid) ?? "Someone", m.title, i);
  }

  // Google busy time. CRM-made events are already counted above from the database.
  await Promise.all(
    users
      .filter((u) => u.googleRefreshToken)
      .map(async (u) => {
        try {
          for (const e of await personEvents(u, from, to)) {
            if (e.visitId || e.crmItem || e.transparent) continue;
            const i = e.allDay && e.startDate ? { start: easternMidnight(e.startDate), end: easternMidnight(e.endDate ?? addDaysYmd(e.startDate, 1)) } : e.start && e.end ? { start: e.start, end: e.end } : null;
            if (i && anyOverlap(intervals, i)) add(u.name, "busy in Google Calendar", i);
          }
        } catch (err) {
          console.error("[conflicts gcal]", u.email, err);
          out.push(`${u.name}: couldn't read their Google Calendar to check`);
        }
      }),
  );
  return [...new Set(out)];
}
