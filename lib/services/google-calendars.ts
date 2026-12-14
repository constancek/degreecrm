// Which Google calendars a person reads (Settings -> Connections, "Calendars to show"), and reading them.
// The CRM writes only to the person's main calendar; reading covers the main one plus any they picked.

import { db } from "@/lib/db";
import { decrypt } from "@/lib/crypto";
import { CalendarError, getCalendarClient, type CalendarEvent } from "@/lib/integrations/google-calendar";
import { ValidationError, type Actor } from "./actor";

type Person = { id: string; email: string; googleRefreshToken: string | null; googleCalendarIds: string[] };

export function readCalendarIds(u: Pick<Person, "googleCalendarIds">): string[] {
  return ["primary", ...u.googleCalendarIds.filter((id) => id && id !== "primary")];
}

/** Events from every calendar the person reads. A calendar that fails is skipped (the main one throws). */
export async function personEvents(u: Person, from: Date, to: Date): Promise<(CalendarEvent & { calendarId: string })[]> {
  if (!u.googleRefreshToken) return [];
  const rt = decrypt(u.googleRefreshToken);
  const cal = getCalendarClient();
  const out: (CalendarEvent & { calendarId: string })[] = [];
  for (const calendarId of readCalendarIds(u)) {
    try {
      out.push(...(await cal.listBetween(rt, from, to, calendarId)).map((e) => ({ ...e, calendarId })));
    } catch (err) {
      if (calendarId === "primary") throw err;
      console.error("[gcal extra calendar]", u.email, calendarId, err);
    }
  }
  return out;
}

/** My Google calendars and which I read. `needsReconnect` = connected before the CRM asked to list calendars. */
export async function myGoogleCalendars(actor: Actor) {
  if (actor.kind !== "user") return { connected: false, needsReconnect: false, calendars: [], chosen: [] as string[] };
  const u = await db.user.findUniqueOrThrow({ where: { id: actor.id }, select: { googleRefreshToken: true, googleCalendarIds: true } });
  if (!u.googleRefreshToken) return { connected: false, needsReconnect: false, calendars: [], chosen: [] as string[] };
  try {
    const calendars = await getCalendarClient().listCalendars(decrypt(u.googleRefreshToken));
    return { connected: true, needsReconnect: false, calendars, chosen: u.googleCalendarIds };
  } catch (err) {
    if (err instanceof CalendarError && (err.status === 403 || err.status === 401)) return { connected: true, needsReconnect: true, calendars: [], chosen: u.googleCalendarIds };
    console.error("[gcal list]", err);
    return { connected: true, needsReconnect: false, calendars: [], chosen: u.googleCalendarIds };
  }
}

export async function setMyGoogleCalendars(actor: Actor, ids: string[]) {
  if (actor.kind !== "user") throw new ValidationError("Sign in first");
  const mine = await myGoogleCalendars(actor);
  if (!mine.connected) throw new ValidationError("Connect Google Calendar first");
  const allowed = new Set(mine.calendars.map((c) => c.id));
  const chosen = [...new Set(ids)].filter((id) => allowed.has(id) && !mine.calendars.find((c) => c.id === id)?.primary).slice(0, 20);
  await db.user.update({ where: { id: actor.id }, data: { googleCalendarIds: chosen } });
}
