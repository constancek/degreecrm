import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { db } from "@/lib/db";
import { holidaysBetween } from "@/lib/holidays";
import { formatPhone } from "@/lib/phone";
import { eventChipStyle } from "@/lib/appointment-types";
import { appSettingsOf } from "@/lib/services/app-settings";
import { calendarViewOf } from "@/lib/services/profile";
import { appointmentCalendar, appointmentSmsTemplate, type CalendarItem } from "@/lib/services/appointments";
import { bookingLinkDraft } from "@/lib/services/booking-forms";
import { listBusinesses } from "@/lib/services/businesses";
import { listCustomers } from "@/lib/services/customers";
import { dealOwners } from "@/lib/services/deals";
import { addDaysYmd, easternMidnight, easternYmd } from "@/lib/services/dispatch";
import { personEvents } from "@/lib/services/google-calendars";
import { scheduleUsers } from "@/lib/services/job-schedule";
import { dealSources } from "@/lib/services/sales-list";
import { createAppointmentAction } from "../appointment-actions";
import { FilterSelect } from "../schedule/filters";
import { estimateDrips } from "@/lib/services/drips";
import { NewAppointment } from "./new-appointment";
import { SendBookingLink } from "./send-booking-link";

export const metadata: Metadata = { title: "Appointments" };

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const monthName = (d: string) => new Date(`${d.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit" });
const span = (a: { start: Date; end: Date }) => `${TIME.format(a.start)} - ${TIME.format(a.end)}`;

function monthDates(date: string) {
  const first = `${date.slice(0, 7)}-01`;
  const last = addDaysYmd(addDaysYmd(`${date.slice(0, 7)}-28`, 4).slice(0, 7) + "-01", -1);
  const out: string[] = [];
  for (let d = addDaysYmd(first, -weekday(first)); d <= addDaysYmd(last, 6 - weekday(last)); d = addDaysYmd(d, 1)) out.push(d);
  return out;
}

type GoogleItem = { id: string; title: string; start: Date | null; end: Date | null; startDate: string | null; endDate: string | null; link: string | null };

/** Bulldog (DripJobs "Appointments"): Month / 3 Days calendar of estimate visits and the other event types. */
export default async function AppointmentsPage({ searchParams }: PageProps<"/appointments">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/calendar");
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const [settings, myView] = await Promise.all([appSettingsOf(current.id), calendarViewOf(user)]);
  const today = easternYmd(new Date());
  const view = (one("view") || myView) === "3day" ? "3day" : "month";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(one("date")) ? one("date") : today;
  const showHolidays = one("holidays") ? one("holidays") !== "0" : settings.showHolidays;
  const type = settings.eventTypes.some((t) => t.name === one("type")) ? one("type") : undefined;
  const dates = view === "month" ? monthDates(date) : [date, addDaysYmd(date, 1), addDaysYmd(date, 2)];
  const from = easternMidnight(dates[0]!);
  const to = easternMidnight(addDaysYmd(dates.at(-1)!, 1));

  const [users, items, contacts, businesses, owners, sources, smsTemplate, me, bookingLink, drips] = await Promise.all([
    scheduleUsers(user, current.id),
    appointmentCalendar(user, current.id, from, to, { type, userId: one("user") || undefined }),
    listCustomers(user, { companyKind: "remodel", companyId: current.id }),
    listBusinesses(user, current.id),
    dealOwners(user, current.id),
    dealSources(user, current.id),
    appointmentSmsTemplate(current.id),
    db.user.findUniqueOrThrow({ where: { id: user.id }, select: { id: true, name: true, email: true, googleRefreshToken: true, googleCalendarIds: true } }),
    bookingLinkDraft(user, current.id),
    estimateDrips(user, current.id),
  ]);

  // Your own Google Calendar (titles: it's yours). Not when looking at one event type or someone else.
  let google: GoogleItem[] = [];
  let googleError = false;
  const showGoogle = Boolean(me.googleRefreshToken) && !type && (!one("user") || one("user") === user.id);
  if (showGoogle) {
    try {
      google = (await personEvents(me, from, to))
        .filter((e) => !e.visitId && !e.crmItem && (e.allDay ? e.startDate : e.start && e.end))
        .map((e) => ({
          id: `${e.calendarId}:${e.id}`,
          title: e.summary || "(No title)",
          start: e.allDay ? null : e.start,
          end: e.allDay ? null : e.end,
          startDate: e.allDay ? e.startDate! : null,
          endDate: e.allDay ? (e.endDate ?? null) : null,
          link: e.htmlLink ?? null,
        }));
    } catch (err) {
      console.error("[appointments gcal]", err);
      googleError = true;
    }
  }
  const googleOn = (d: string) => google.filter((g) => (g.startDate ? g.startDate <= d && (g.endDate ?? addDaysYmd(g.startDate, 1)) > d : easternYmd(g.start!) === d));
  const holidays = showHolidays ? holidaysBetween(dates[0]!, addDaysYmd(dates.at(-1)!, 1)) : [];
  const on = (d: string) => items.filter((a) => easternYmd(a.start) === d);
  const href = (patch: Record<string, string>) => {
    const next = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string" && e[0] !== "saved"));
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    return `/appointments?${next}`;
  };
  const step = view === "month" ? (n: number) => addDaysYmd(`${date.slice(0, 7)}-15`, n * 30).slice(0, 7) + "-01" : (n: number) => addDaysYmd(date, n * 3);
  const saved = one("saved");

  return (
    <div className="w-full space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Appointments</h1>
        <div className="flex flex-wrap items-center gap-3">
          <Link href="/settings?section=connections" className="text-sm text-brand hover:underline">
            {me.googleRefreshToken ? "Google Calendar connected" : "Connect Google Calendar"}
          </Link>
          {bookingLink && <SendBookingLink draft={bookingLink} />}
          <NewAppointment
            action={createAppointmentAction.bind(null, current.id)}
            contacts={contacts.map((c) => ({
              id: c.id,
              name: c.name,
              businessId: c.businessId,
              detail: [c.properties[0]?.street, c.phone && formatPhone(c.phone), c.email].filter(Boolean).join(", "),
            }))}
            businesses={businesses.map((b) => ({ id: b.id, name: b.legalName }))}
            users={users}
            owners={owners}
            sources={sources}
            me={user.id}
            day={view === "3day" || date.slice(0, 7) !== today.slice(0, 7) ? date : today}
            smsTemplate={smsTemplate}
            types={settings.eventTypes}
            confirmEstimates={settings.estimateConfirm}
            {...drips}
          />
        </div>
      </div>
      {saved && (
        <p role="status" className="border border-green-300 bg-green-50 p-3 text-sm text-green-900">
          {saved}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <nav aria-label="View" className="inline-flex overflow-hidden border border-gray-200 bg-white text-sm">
          <Link
            href={href({ view: "month" })}
            aria-current={view === "month" ? "page" : undefined}
            className={`px-4 py-2 ${view === "month" ? "bg-gray-100 font-semibold" : "hover:bg-gray-50"}`}
          >
            Month
          </Link>
          <Link
            href={href({ view: "3day", date: view === "month" && date.slice(0, 7) !== today.slice(0, 7) ? date : today })}
            aria-current={view === "3day" ? "page" : undefined}
            className={`border-l border-gray-200 px-4 py-2 ${view === "3day" ? "bg-gray-100 font-semibold" : "hover:bg-gray-50"}`}
          >
            3 Days
          </Link>
        </nav>
        <div className="inline-flex items-center border border-gray-200 bg-white text-sm">
          <Link href={href({ date: step(-1) })} className="px-3 py-2 hover:bg-gray-50" aria-label="Previous">
            ‹
          </Link>
          <span className="min-w-40 px-2 text-center font-medium" aria-live="polite">
            {view === "month" ? monthName(date) : `${dayName(dates[0]!)} – ${dayName(dates[2]!)}`}
          </span>
          <Link href={href({ date: step(1) })} className="px-3 py-2 hover:bg-gray-50" aria-label="Next">
            ›
          </Link>
        </div>
        <Link href={href({ date: "" })} className="btn-secondary">
          Today
        </Link>
        <FilterSelect name="type" label="Event type" options={[{ value: "", label: "All Event Types" }, ...settings.eventTypes.map((t) => ({ value: t.name, label: t.name }))]} />
        <FilterSelect name="user" label="User" options={[{ value: "", label: "All Users" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
        <Link href={href({ holidays: showHolidays ? "0" : "1" })} role="switch" aria-checked={showHolidays} className="flex items-center gap-2 text-sm text-gray-700">
          <span className={`relative inline-block h-5 w-9 rounded-full ${showHolidays ? "bg-brand" : "bg-gray-300"}`}>
            <span className={`absolute top-0.5 size-4 rounded-full bg-white transition-all ${showHolidays ? "left-4.5" : "left-0.5"}`} />
          </span>
          Holidays
        </Link>
      </div>
      {googleError && <p className="text-sm text-amber-700">Couldn&apos;t read your Google Calendar just now.</p>}

      {view === "month" ? (
        <section aria-label={`Appointments for ${monthName(date)}`} className="overflow-hidden border border-gray-200 bg-white">
          <div className="grid grid-cols-7 border-b border-gray-200 bg-gray-50 text-center text-sm font-semibold text-gray-700">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-2">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {dates.map((d) => {
              const inMonth = d.slice(0, 7) === date.slice(0, 7);
              const weekend = weekday(d) === 0 || weekday(d) === 6;
              return (
                <div
                  key={d}
                  aria-label={dayName(d)}
                  className={`min-h-28 border-r border-b border-gray-100 p-1.5 text-xs ${d === today ? "bg-amber-50" : weekend || !inMonth ? "bg-gray-50" : ""}`}
                >
                  <div className={`mb-1 text-right text-sm ${inMonth ? "text-gray-800" : "text-gray-400"} ${d === today ? "font-bold" : ""}`}>{Number(d.slice(8))}</div>
                  <div className="space-y-1">
                    {holidays
                      .filter((h) => h.date === d)
                      .map((h) => (
                        <div
                          key={h.name}
                          className="truncate border-l-4 border-l-gray-400 bg-[repeating-linear-gradient(135deg,#f3f4f6,#f3f4f6_6px,#e5e7eb_6px,#e5e7eb_12px)] px-1.5 py-0.5 font-semibold text-gray-700"
                        >
                          {h.name}
                        </div>
                      ))}
                    {on(d).map((a) => (
                      <Chip key={a.key} a={a} />
                    ))}
                    {googleOn(d).map((g) => (
                      <GoogleChip key={g.id} g={g} color={settings.googleColor} />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <section aria-label="Appointments for 3 days" className="grid gap-3 md:grid-cols-3">
          {dates.map((d) => (
            <div key={d} aria-label={dayName(d)} className={`min-h-80 border border-gray-200 bg-white p-3 ${d === today ? "ring-2 ring-amber-300" : ""}`}>
              <h2 className="mb-2 font-semibold text-gray-900">{dayName(d)}</h2>
              <div className="space-y-2">
                {holidays
                  .filter((h) => h.date === d)
                  .map((h) => (
                    <p key={h.name} className="bg-gray-100 px-2 py-1 text-sm font-semibold text-gray-700">
                      {h.name}
                    </p>
                  ))}
                {on(d).length === 0 && googleOn(d).length === 0 && !holidays.some((h) => h.date === d) && <p className="text-sm text-gray-400">Nothing scheduled</p>}
                {on(d).map((a) => (
                  <Chip key={a.key} a={a} full />
                ))}
                {googleOn(d).map((g) => (
                  <GoogleChip key={g.id} g={g} color={settings.googleColor} full />
                ))}
              </div>
            </div>
          ))}
        </section>
      )}
      <p className="text-xs text-gray-500">An On-Site Estimate lives on its deal (change it there). Confirmation emails and texts go only when you tick them on the form.</p>
    </div>
  );
}

function Chip({ a, full }: { a: CalendarItem; full?: boolean }) {
  const label = `${a.customerName} - ${a.type}`;
  if (!full)
    return (
      <Link
        href={a.href}
        title={`${span(a)} ${label}${a.userName ? `, ${a.userName}` : ""}`}
        style={eventChipStyle(a.color)}
        className="block border-l-4 px-1.5 py-0.5 text-gray-900 hover:brightness-95"
      >
        <span className="block text-[11px] opacity-80">{span(a)}</span>
        <span className="block truncate font-semibold">{label}</span>
      </Link>
    );
  return (
    <Link href={a.href} style={eventChipStyle(a.color)} className="block border-l-4 p-2 text-sm text-gray-900 hover:brightness-95">
      <span className="block text-xs font-semibold opacity-80">
        {a.type}, {span(a)}
      </span>
      <span className="block font-semibold">{a.customerName}</span>
      {a.kind === "deal" && <span className="block text-xs">{a.title}</span>}
      {a.address && <span className="block text-xs">{a.address}</span>}
      {a.userName && <span className="block text-xs">With {a.userName}</span>}
    </Link>
  );
}

function GoogleChip({ g, color, full }: { g: GoogleItem; color: string; full?: boolean }) {
  const when = g.start && g.end ? span({ start: g.start, end: g.end }) : "All day";
  const body = (
    <>
      <span className="flex items-center justify-between gap-1 text-[11px] opacity-80">
        {when} <span className="border border-gray-300 bg-white px-1">Google</span>
      </span>
      <span className={`block font-semibold ${full ? "" : "truncate"}`}>{g.title}</span>
    </>
  );
  const cls = `block border-l-4 px-1.5 py-0.5 text-gray-800 ${full ? "p-2 text-sm" : ""}`;
  return g.link ? (
    <a href={g.link} target="_blank" rel="noreferrer" style={eventChipStyle(color)} className={`${cls} hover:brightness-95`}>
      {body}
    </a>
  ) : (
    <div style={eventChipStyle(color)} className={cls}>{body}</div>
  );
}
