// Eastern-time helpers for forms (pure; safe in client and server code). The office types times in Eastern.

const ZONE = "America/New_York";

/** Minutes Eastern is behind UTC at this moment (300 in winter, 240 in summer). */
function offsetMinutes(at: Date): number {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(at).map((x) => [x.type, x.value]));
  const asUtc = Date.UTC(+p.year!, +p.month! - 1, +p.day!, +p.hour!, +p.minute!);
  return Math.round((at.getTime() - asUtc) / 60_000);
}

/** "2026-12-15T08:00" (a datetime-local value, Eastern) to the moment it means. Null when it isn't one. */
export function easternLocalToDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const naive = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  // Two passes settle the offset around a daylight-saving change.
  let t = naive + offsetMinutes(new Date(naive)) * 60_000;
  t = naive + offsetMinutes(new Date(t)) * 60_000;
  return new Date(t);
}

/** A moment as a datetime-local value in Eastern. */
export function dateToEasternLocal(d: Date): string {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: ZONE, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

/** Tomorrow at "HH:MM" in Eastern, as a datetime-local value. */
export function tomorrowAt(time: string, now = new Date()): string {
  const day = dateToEasternLocal(new Date(now.getTime() + 86_400_000)).slice(0, 10);
  return `${day}T${time}`;
}

/** Tomorrow at 8:00 in Eastern (DripJobs' "Tomorrow at" default). */
export const tomorrowAt8 = (now = new Date()) => tomorrowAt("08:00", now);
