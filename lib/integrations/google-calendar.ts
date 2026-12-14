// Google Calendar (per person, scope calendar.events + calendar.calendarlist.readonly). CRM items are written to the
// person's primary calendar; reading can cover other calendars they picked (User.googleCalendarIds).
// The same Google OAuth client as staff sign-in is used for the separate "Connect Google Calendar" grant.

export const CALENDAR_SCOPE = "https://www.googleapis.com/auth/calendar.events";
/** Lets the CRM list a person's calendars so they can pick which to show. Older connections don't have it. */
export const CALENDAR_LIST_SCOPE = "https://www.googleapis.com/auth/calendar.calendarlist.readonly";

export type CalendarEventInput = {
  eventId: string | null;
  summary: string;
  location: string;
  description: string;
  start: Date;
  end: Date;
  /** Degree visits (crmVisitId, synced back from Google). Other CRM items use crmItem. */
  visitId?: string;
  /** Bulldog schedule items and appointments: "jobEvent:<id>" / "deal:<id>". Never synced back. */
  crmItem?: string;
  /** All-day items: Eastern dates, end exclusive. */
  allDay?: { startDate: string; endDate: string };
};

export type GoogleCalendarInfo = { id: string; name: string; primary: boolean };

export type CalendarEvent = {
  id: string;
  status: string; // confirmed | cancelled
  start: Date | null;
  end: Date | null;
  visitId: string | null;
  /** Set on Bulldog items the CRM wrote (drawn from the database instead). */
  crmItem?: string | null;
  summary: string;
  allDay: boolean;
  transparent: boolean;
  /** All-day events: Eastern calendar dates "YYYY-MM-DD", end exclusive (as Google returns them). */
  startDate?: string;
  endDate?: string;
  /** Opens the event in Google Calendar. */
  htmlLink?: string;
};

export interface CalendarClient {
  /** Creates or updates the event; returns its id. A missing event (deleted in Google) is recreated. */
  upsertEvent(refreshToken: string, e: CalendarEventInput): Promise<string>;
  deleteEvent(refreshToken: string, eventId: string): Promise<void>;
  /** Events changed since `updatedMin` (includes cancelled ones). */
  listChanged(refreshToken: string, updatedMin: Date): Promise<CalendarEvent[]>;
  /** Events in a window (dispatch board busy blocks, the calendar page). `calendarId` defaults to "primary". */
  listBetween(refreshToken: string, timeMin: Date, timeMax: Date, calendarId?: string): Promise<CalendarEvent[]>;
  /** The person's calendars (needs CALENDAR_LIST_SCOPE; a 403 means they connected before it was asked for). */
  listCalendars(refreshToken: string): Promise<GoogleCalendarInfo[]>;
}

export class CalendarError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const tokenCache = new Map<string, { token: string; expires: number }>();

async function accessToken(refreshToken: string): Promise<string> {
  const hit = tokenCache.get(refreshToken);
  if (hit && hit.expires > Date.now() + 60_000) return hit.token;
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: process.env.AUTH_GOOGLE_ID ?? "",
      client_secret: process.env.AUTH_GOOGLE_SECRET ?? "",
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !data.access_token) throw new CalendarError(`Google token refresh failed: ${data.error ?? res.status}`, res.status === 400 ? 401 : res.status);
  tokenCache.set(refreshToken, { token: data.access_token, expires: Date.now() + (data.expires_in ?? 3600) * 1000 });
  return data.access_token;
}

type GEvent = {
  id: string;
  status: string;
  summary?: string;
  transparency?: string;
  htmlLink?: string;
  start?: { dateTime?: string; date?: string };
  end?: { dateTime?: string; date?: string };
  extendedProperties?: { private?: Record<string, string> };
};

function toEvent(e: GEvent): CalendarEvent {
  const allDay = Boolean(e.start?.date && !e.start?.dateTime);
  return {
    id: e.id,
    status: e.status,
    summary: e.summary ?? "",
    start: e.start?.dateTime ? new Date(e.start.dateTime) : e.start?.date ? new Date(`${e.start.date}T00:00:00`) : null,
    end: e.end?.dateTime ? new Date(e.end.dateTime) : e.end?.date ? new Date(`${e.end.date}T00:00:00`) : null,
    visitId: e.extendedProperties?.private?.crmVisitId ?? null,
    crmItem: e.extendedProperties?.private?.crmItem ?? null,
    allDay,
    transparent: e.transparency === "transparent",
    startDate: e.start?.date,
    endDate: e.end?.date,
    htmlLink: e.htmlLink,
  };
}

export function createGoogleCalendarClient(): CalendarClient {
  const base = "https://www.googleapis.com/calendar/v3/calendars/primary/events";
  const eventsOf = (calendarId: string) => `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events`;
  async function g<T>(refreshToken: string, url: string, init: RequestInit = {}): Promise<T> {
    const res = await fetch(url, {
      ...init,
      headers: { authorization: `Bearer ${await accessToken(refreshToken)}`, "content-type": "application/json", ...init.headers },
    });
    if (!res.ok) throw new CalendarError(`Google Calendar ${init.method ?? "GET"}: ${res.status} ${(await res.text()).slice(0, 200)}`, res.status);
    return (res.status === 204 ? {} : await res.json()) as T;
  }
  function body(e: CalendarEventInput) {
    return JSON.stringify({
      summary: e.summary,
      location: e.location,
      description: e.description,
      start: e.allDay ? { date: e.allDay.startDate } : { dateTime: e.start.toISOString(), timeZone: "America/New_York" },
      end: e.allDay ? { date: e.allDay.endDate } : { dateTime: e.end.toISOString(), timeZone: "America/New_York" },
      reminders: { useDefault: false, overrides: [{ method: "popup", minutes: 60 }] },
      extendedProperties: { private: e.visitId ? { crmVisitId: e.visitId } : { crmItem: e.crmItem ?? "" } },
    });
  }
  return {
    async upsertEvent(rt, e) {
      if (e.eventId) {
        try {
          const updated = await g<GEvent>(rt, `${base}/${encodeURIComponent(e.eventId)}`, { method: "PUT", body: body(e) });
          return updated.id;
        } catch (err) {
          if (!(err instanceof CalendarError) || (err.status !== 404 && err.status !== 410)) throw err;
        }
      }
      const created = await g<GEvent>(rt, base, { method: "POST", body: body(e) });
      return created.id;
    },
    async deleteEvent(rt, eventId) {
      try {
        await g(rt, `${base}/${encodeURIComponent(eventId)}`, { method: "DELETE" });
      } catch (err) {
        if (!(err instanceof CalendarError) || (err.status !== 404 && err.status !== 410)) throw err;
      }
    },
    async listChanged(rt, updatedMin) {
      const out: CalendarEvent[] = [];
      let pageToken: string | undefined;
      do {
        const qs = new URLSearchParams({
          updatedMin: updatedMin.toISOString(),
          showDeleted: "true",
          singleEvents: "true",
          maxResults: "250",
          ...(pageToken ? { pageToken } : {}),
        });
        const page = await g<{ items?: GEvent[]; nextPageToken?: string }>(rt, `${base}?${qs}`);
        // Only events the CRM created (they carry crmVisitId).
        out.push(...(page.items ?? []).map(toEvent).filter((e) => e.visitId));
        pageToken = page.nextPageToken;
      } while (pageToken);
      return out;
    },
    async listCalendars(rt) {
      const page = await g<{ items?: { id: string; summary?: string; summaryOverride?: string; primary?: boolean; accessRole?: string }[] }>(rt, "https://www.googleapis.com/calendar/v3/users/me/calendarList?maxResults=250");
      return (page.items ?? []).map((c) => ({ id: c.id, name: c.summaryOverride || c.summary || c.id, primary: Boolean(c.primary) }));
    },
    async listBetween(rt, timeMin, timeMax, calendarId = "primary") {
      const out: CalendarEvent[] = [];
      let pageToken: string | undefined;
      do {
        const qs = new URLSearchParams({
          timeMin: timeMin.toISOString(),
          timeMax: timeMax.toISOString(),
          singleEvents: "true",
          orderBy: "startTime",
          maxResults: "250",
          ...(pageToken ? { pageToken } : {}),
        });
        const page = await g<{ items?: GEvent[]; nextPageToken?: string }>(rt, `${calendarId === "primary" ? base : eventsOf(calendarId)}?${qs}`);
        out.push(...(page.items ?? []).map(toEvent).filter((e) => e.status !== "cancelled"));
        pageToken = page.nextPageToken;
      } while (pageToken && out.length < 2000);
      return out;
    },
  };
}

// ---- Mock -------------------------------------------------------------------------

type MockEvent = CalendarEventInput & { id: string; status: string; owner: string; updated: number; calendarId?: string; transparent?: boolean };
const mockEvents: Map<string, MockEvent> = ((globalThis as Record<string, unknown>).__mockGcal ??= new Map()) as Map<string, MockEvent>;

const mockCalendars: Map<string, GoogleCalendarInfo[]> = ((globalThis as Record<string, unknown>).__mockGcalLists ??= new Map()) as Map<string, GoogleCalendarInfo[]>;

export function createMockCalendarClient(): CalendarClient & { events: Map<string, MockEvent>; calendars: Map<string, GoogleCalendarInfo[]>; move(id: string, start: Date, end: Date): void } {
  const view = (e: MockEvent): CalendarEvent => ({ id: e.id, status: e.status, start: e.start, end: e.end, visitId: e.visitId ?? null, crmItem: e.crmItem ?? null, summary: e.summary, allDay: Boolean(e.allDay), transparent: Boolean(e.transparent), startDate: e.allDay?.startDate, endDate: e.allDay?.endDate });
  return {
    events: mockEvents,
    calendars: mockCalendars,
    async listCalendars(rt) {
      return mockCalendars.get(rt) ?? [{ id: "primary", name: "Main calendar", primary: true }];
    },
    async upsertEvent(rt, e) {
      const id = e.eventId && mockEvents.has(e.eventId) ? e.eventId : `evt_${mockEvents.size + 1}_${Date.now()}`;
      mockEvents.set(id, { ...e, eventId: id, id, status: "confirmed", owner: rt, updated: Date.now() });
      return id;
    },
    async deleteEvent(_rt, id) {
      const e = mockEvents.get(id);
      if (e) mockEvents.set(id, { ...e, status: "cancelled", updated: Date.now() });
    },
    async listChanged(rt, since) {
      return [...mockEvents.values()]
        .filter((e) => e.owner === rt && e.updated >= since.getTime() && e.visitId)
        .map(view);
    },
    async listBetween(rt, a, b, calendarId = "primary") {
      return [...mockEvents.values()]
        .filter((e) => e.owner === rt && (e.calendarId ?? "primary") === calendarId && e.status !== "cancelled" && e.end > a && e.start < b)
        .map(view);
    },
    move(id, start, end) {
      const e = mockEvents.get(id);
      if (e) mockEvents.set(id, { ...e, start, end, updated: Date.now() });
    },
  };
}

let override: CalendarClient | null = null;
export function setCalendarClient(c: CalendarClient | null) {
  override = c;
}
export function getCalendarClient(): CalendarClient {
  if (override) return override;
  if (process.env.MOCK_INTEGRATIONS === "1" && process.env.VERCEL_ENV !== "production") return createMockCalendarClient();
  return createGoogleCalendarClient();
}
