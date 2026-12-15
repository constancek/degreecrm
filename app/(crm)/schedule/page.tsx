import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormDialog } from "@/components/ui/form-dialog";
import { companyScope } from "@/lib/company-scope";
import { holidaysBetween } from "@/lib/holidays";
import { addDaysYmd, easternMidnight, easternYmd } from "@/lib/services/dispatch";
import { JOB_EVENT_LABEL, JOB_EVENT_TYPES, jobsToSchedule, schedulableJobs, scheduleCrew, scheduleEvents, scheduleUsers, type ScheduleEvent } from "@/lib/services/job-schedule";
import type { JobEventType } from "@/generated/prisma/client";
import { saveJobEventAction } from "../schedule-actions";
import { EventFields } from "./event-fields";
import { FilterSelect } from "./filters";
import { appSettingsOf } from "@/lib/services/app-settings";
import { calendarViewOf } from "@/lib/services/profile";
import { formatCents } from "@/lib/money";
import type { AppSettings } from "@/lib/app-settings";
import { listCompanyCalendars } from "@/lib/services/company-calendars";
import { appointmentsBetween } from "@/lib/services/deals";
import { labelClass } from "@/lib/job-label-colors";

export const metadata: Metadata = { title: "Job Schedule" };

const TONE: Record<JobEventType, string> = {
  work: "border-l-brand bg-brand/10 text-gray-900",
  inspection: "border-l-amber-500 bg-amber-50 text-amber-950",
  delivery: "border-l-sky-500 bg-sky-50 text-sky-950",
  meeting: "border-l-emerald-500 bg-emerald-50 text-emerald-950",
  other: "border-l-gray-400 bg-gray-100 text-gray-800",
};
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const weekday = (d: string) => new Date(`${d}T12:00:00Z`).getUTCDay();
const monthName = (d: string) => new Date(`${d.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
const dayName = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const time12 = (t: string) => {
  const [h, m] = t.split(":").map(Number) as [number, number];
  return `${((h + 11) % 12) + 1}${m ? `:${String(m).padStart(2, "0")}` : ""}${h < 12 ? "am" : "pm"}`;
};

function monthDates(date: string) {
  const first = `${date.slice(0, 7)}-01`;
  const last = addDaysYmd(addDaysYmd(`${date.slice(0, 7)}-28`, 4).slice(0, 7) + "-01", -1);
  const from = addDaysYmd(first, -weekday(first));
  const to = addDaysYmd(last, 6 - weekday(last));
  const out: string[] = [];
  for (let d = from; d <= to; d = addDaysYmd(d, 1)) out.push(d);
  return out;
}

export default async function SchedulePage({ searchParams }: PageProps<"/schedule">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/calendar");
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const [settings, myView] = await Promise.all([appSettingsOf(current.id), calendarViewOf(user)]);
  const today = easternYmd(new Date());
  const view = (one("view") || myView) === "3day" ? "3day" : "month";
  const date = /^\d{4}-\d{2}-\d{2}$/.test(one("date")) ? one("date") : today;
  const showHolidays = one("holidays") ? one("holidays") !== "0" : settings.showHolidays;
  const type = JOB_EVENT_TYPES.includes(one("type") as JobEventType) ? (one("type") as JobEventType) : undefined;
  const dates = view === "month" ? monthDates(date) : [date, addDaysYmd(date, 1), addDaysYmd(date, 2)];
  const calendars = await listCompanyCalendars(user, current.id);
  // Calendars shown: all unless some are switched off (?off=id,id; "none" = items on no calendar).
  const off = one("off").split(",").filter(Boolean);
  const shownCalendars = off.length ? [...calendars.map((c) => c.id), "none"].filter((id) => !off.includes(id)) : undefined;
  const showAppts = one("appts") !== "0";
  const [crew, users, events, toSchedule, jobs, appts] = await Promise.all([
    scheduleCrew(user, current.id),
    scheduleUsers(user, current.id),
    scheduleEvents(user, current.id, { from: dates[0]!, to: dates.at(-1)!, crewId: one("crew") || undefined, userId: one("user") || undefined, type, calendarIds: shownCalendars }),
    jobsToSchedule(user, current.id),
    schedulableJobs(user, current.id),
    showAppts && !one("crew") && !type ? appointmentsBetween(user, current.id, easternMidnight(dates[0]!), easternMidnight(addDaysYmd(dates.at(-1)!, 1)), shownCalendars) : Promise.resolve([]),
  ]);
  const userName = one("user") ? users.find((u) => u.id === one("user"))?.name : undefined;
  const apptsOn = (d: string) => appts.filter((a) => easternYmd(a.appointmentAt!) === d && (!userName || a.appointmentWith === userName));
  const toggleOff = (id: string) => (off.includes(id) ? off.filter((x) => x !== id) : [...off, id]).join(",");
  const holidays = showHolidays ? holidaysBetween(dates[0]!, addDaysYmd(dates.at(-1)!, 1)) : [];
  const on = (d: string) => events.filter((e) => e.startDate <= d && e.endDate >= d);
  const href = (patch: Record<string, string>) => {
    const next = new URLSearchParams(Object.entries(sp).filter((e): e is [string, string] => typeof e[1] === "string"));
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    return `/schedule?${next}`;
  };
  const step = view === "month" ? (n: number) => addDaysYmd(`${date.slice(0, 7)}-15`, n * 30).slice(0, 7) + "-01" : (n: number) => addDaysYmd(date, n * 3);
  const jobOptions = jobs.map((j) => ({ id: j.id, label: `${j.number}, ${j.title}${j.customer ? ` (${j.customer.name})` : ""}` }));

  return (
    <div className="w-full space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Job Schedule</h1>
        <FormDialog button="+ Add to schedule" className="btn-primary" title="Add to the schedule" wide action={saveJobEventAction.bind(null, null, null)}>
          <EventFields jobs={jobOptions} crew={crew} users={users} calendars={calendars} day={view === "3day" ? date : today} startTime={settings.jobStartTime} />
        </FormDialog>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <nav aria-label="View" className="inline-flex overflow-hidden rounded-lg border border-gray-200 bg-white text-sm">
          <Link href={href({ view: "month" })} aria-current={view === "month" ? "page" : undefined} className={`px-4 py-2 ${view === "month" ? "bg-gray-100 font-semibold" : "hover:bg-gray-50"}`}>
            Month
          </Link>
          <Link href={href({ view: "3day", date: view === "month" && date.slice(0, 7) !== today.slice(0, 7) ? date : today })} aria-current={view === "3day" ? "page" : undefined} className={`border-l border-gray-200 px-4 py-2 ${view === "3day" ? "bg-gray-100 font-semibold" : "hover:bg-gray-50"}`}>
            3 Days
          </Link>
        </nav>
        <div className="inline-flex items-center rounded-lg border border-gray-200 bg-white text-sm">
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
        <FilterSelect name="crew" label="Crew" options={[{ value: "", label: "All Crews" }, ...crew.map((c) => ({ value: c.id, label: c.name }))]} />
        <FilterSelect name="user" label="User" options={[{ value: "", label: "All Users" }, ...users.map((u) => ({ value: u.id, label: u.name }))]} />
        <FilterSelect name="type" label="Event type" options={[{ value: "", label: "All Event Types" }, ...JOB_EVENT_TYPES.map((t) => ({ value: t, label: JOB_EVENT_LABEL[t] }))]} />
        <Link href={href({ holidays: showHolidays ? "0" : "1" })} role="switch" aria-checked={showHolidays} className="flex items-center gap-2 text-sm text-gray-700">
          <span className={`relative inline-block h-5 w-9 rounded-full ${showHolidays ? "bg-brand" : "bg-gray-300"}`}>
            <span className={`absolute top-0.5 size-4 rounded-full bg-white transition-all ${showHolidays ? "left-4.5" : "left-0.5"}`} />
          </span>
          Holidays
        </Link>
      </div>

      <nav aria-label="Calendars" className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-gray-600">Calendars:</span>
        {[...calendars.map((c) => ({ id: c.id, name: c.name, color: c.color })), { id: "none", name: "No calendar", color: "gray" }].map((c) => {
          const shown = !off.includes(c.id);
          return (
            <Link key={c.id} href={href({ off: toggleOff(c.id) })} role="switch" aria-checked={shown} className={`inline-flex items-center gap-1.5 px-2 py-1 ring-1 ring-inset ${shown ? labelClass(c.color) : "text-gray-400 ring-gray-200 line-through"}`}>
              {c.name}
            </Link>
          );
        })}
        <Link href={href({ appts: showAppts ? "0" : "" })} role="switch" aria-checked={showAppts} className={`inline-flex items-center px-2 py-1 ring-1 ring-inset ${showAppts ? "ring-gray-400" : "text-gray-400 ring-gray-200 line-through"}`}>
          Sales appointments
        </Link>
        {calendars.length === 0 && (
          <Link href="/settings?section=calendars" className="text-brand">
            Add calendars in Settings
          </Link>
        )}
      </nav>

      <div className="grid gap-5 xl:grid-cols-[1fr_280px]">
        {view === "month" ? (
          <section aria-label={`Schedule for ${monthName(date)}`} className="overflow-hidden rounded-xl border border-gray-200 bg-white">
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
                return (
                  <div key={d} aria-label={dayName(d)} className={`min-h-28 border-r border-b border-gray-100 p-1.5 text-xs ${inMonth ? "" : "bg-gray-50/70"} ${d === today ? "bg-amber-50/60" : ""}`}>
                    <div className={`mb-1 text-right text-sm ${inMonth ? "text-gray-800" : "text-gray-400"} ${d === today ? "font-bold" : ""}`}>{Number(d.slice(8))}</div>
                    <div className="space-y-1">
                      {holidays
                        .filter((h) => h.date === d)
                        .map((h) => (
                          <div key={h.name} className="truncate rounded border-l-4 border-l-gray-400 bg-[repeating-linear-gradient(135deg,#f3f4f6,#f3f4f6_6px,#e5e7eb_6px,#e5e7eb_12px)] px-1.5 py-0.5 font-semibold text-gray-700">
                            {h.name}
                          </div>
                        ))}
                      {apptsOn(d).map((a) => (
                        <ApptChip key={a.id} a={a} />
                      ))}
                      {on(d).map((e) => (
                        <Chip key={e.id} e={e} d={d} extra={banner(e, settings)} />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ) : (
          <section aria-label="Schedule for 3 days" className="grid gap-3 md:grid-cols-3">
            {dates.map((d) => (
              <div key={d} aria-label={dayName(d)} className={`min-h-80 rounded-xl border border-gray-200 bg-white p-3 ${d === today ? "ring-2 ring-amber-300" : ""}`}>
                <h2 className="mb-2 font-semibold text-gray-900">{dayName(d)}</h2>
                <div className="space-y-2">
                  {holidays
                    .filter((h) => h.date === d)
                    .map((h) => (
                      <p key={h.name} className="rounded bg-gray-100 px-2 py-1 text-sm font-semibold text-gray-700">
                        {h.name}
                      </p>
                    ))}
                  {on(d).length === 0 && apptsOn(d).length === 0 && !holidays.some((h) => h.date === d) && <p className="text-sm text-gray-400">Nothing scheduled</p>}
                  {apptsOn(d).map((a) => (
                    <ApptChip key={a.id} a={a} full />
                  ))}
                  {on(d).map((e) => (
                    <Link key={e.id} href={`/jobs/${e.job.id}?tab=schedule`} className={`block rounded-md p-2 text-sm hover:brightness-95 ${tone(e)}`}>
                      <span className="block text-xs font-semibold opacity-70">
                        {JOB_EVENT_LABEL[e.type]}
                        {e.startTime && d === e.startDate ? `, ${time12(e.startTime)}${e.endTime ? `–${time12(e.endTime)}` : ""}` : ""}
                      </span>
                      <span className="block font-semibold">{e.title || e.job.title}{settings.totalOnBanner ? `, ${formatCents(e.job.totalCents)}` : ""}</span>
                      <span className="block text-xs">
                        {e.job.number}, {e.job.customer?.name}
                        {e.job.property ? `, ${e.job.property.street}, ${e.job.property.city}` : ""}
                      </span>
                      {e.crew.length > 0 && <span className="block text-xs">Crew: {e.crew.join(", ")}</span>}
                      {e.user && <span className="block text-xs">In charge: {e.user.name}</span>}
                      {e.calendar && <span className="block text-xs">Calendar: {e.calendar.name}</span>}
                    </Link>
                  ))}
                </div>
              </div>
            ))}
          </section>
        )}

        <aside aria-label="Needs scheduling" className="h-fit rounded-xl border border-gray-200 bg-white p-4">
          <h2 className="font-semibold">Needs scheduling</h2>
          <p className="text-xs text-gray-500">Sold jobs with nothing on the schedule.</p>
          {toSchedule.length === 0 ? (
            <p className="mt-3 text-sm text-gray-500">All caught up.</p>
          ) : (
            <ul className="mt-3 divide-y divide-gray-100">
              {toSchedule.map((j) => (
                <li key={j.id} className="py-2 text-sm">
                  <Link href={`/jobs/${j.id}?tab=schedule`} className="font-medium text-brand hover:underline">
                    {j.number}, {j.title}
                  </Link>
                  <span className="block text-xs text-gray-500">
                    {j.customer?.name}
                    {j.startDate ? `, planned start ${j.startDate}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
      <p className="text-xs text-gray-500">The schedule is a plan for the office. Nothing here texts the crew or the customer.</p>
    </div>
  );
}

/** What Settings -> Calendars adds after the title: crew names, the job's total. */
function banner(e: ScheduleEvent, s: AppSettings) {
  return [s.crewOnBanner && e.crew.length ? e.crew.join(", ") : "", s.totalOnBanner ? formatCents(e.job.totalCents) : ""].filter(Boolean).join(", ");
}

function Chip({ e, d, extra }: { e: ScheduleEvent; d: string; extra: string }) {
  const starts = d === e.startDate;
  const label = `${e.title || e.job.title}, ${e.job.customer?.name ?? e.job.number}`;
  return (
    <Link
      href={`/jobs/${e.job.id}?tab=schedule`}
      title={`${JOB_EVENT_LABEL[e.type]}: ${e.title || e.job.title} (${e.job.customer?.name ?? ""})${e.crew.length ? `, Crew: ${e.crew.join(", ")}` : ""}${e.calendar ? `, ${e.calendar.name}` : ""}`}
      className={`block truncate rounded px-1.5 py-0.5 font-medium hover:brightness-95 ${tone(e)} ${starts ? "" : "opacity-80"}`}
    >
      {starts && e.startTime ? `${time12(e.startTime)} ` : ""}
      {starts ? label : `↳ ${label}`}
      {extra && <span className="block truncate font-normal">{extra}</span>}
    </Link>
  );
}

/** On a calendar: that calendar's colour. Otherwise the event type's. */
function tone(e: ScheduleEvent) {
  return e.calendar ? `ring-1 ring-inset ${labelClass(e.calendar.color)}` : `border-l-4 ${TONE[e.type]}`;
}

type Appt = Awaited<ReturnType<typeof appointmentsBetween>>[number];
const APPT_TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

function ApptChip({ a, full }: { a: Appt; full?: boolean }) {
  const cls = a.appointmentCalendar ? labelClass(a.appointmentCalendar.color) : "bg-white text-gray-900 ring-gray-400";
  const time = `${APPT_TIME.format(a.appointmentAt!)}${a.appointmentEnd ? `–${APPT_TIME.format(a.appointmentEnd)}` : ""}`;
  if (!full)
    return (
      <Link href={`/sales/${a.id}`} title={`${a.appointmentType || "Appointment"}: ${a.customer.name}, ${time}${a.appointmentWith ? `, with ${a.appointmentWith}` : ""}`} className={`block truncate px-1.5 py-0.5 font-medium ring-1 ring-inset ${cls}`}>
        {APPT_TIME.format(a.appointmentAt!)} {a.customer.name}
      </Link>
    );
  return (
    <Link href={`/sales/${a.id}`} className={`block p-2 text-sm ring-1 ring-inset hover:brightness-95 ${cls}`}>
      <span className="block text-xs font-semibold opacity-70">
        {a.appointmentType || "Appointment"}, {time}
      </span>
      <span className="block font-semibold">{a.customer.name}</span>
      <span className="block text-xs">{a.title}</span>
      {a.appointmentWith && <span className="block text-xs">With {a.appointmentWith}</span>}
      {a.appointmentCalendar && <span className="block text-xs">Calendar: {a.appointmentCalendar.name}</span>}
    </Link>
  );
}
