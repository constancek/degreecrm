import type { Metadata } from "next";
import Link from "next/link";
import { ClockBar } from "@/components/ops/clock-bar";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { formatYmd, hoursLabel } from "@/lib/format";
import { isOwner } from "@/lib/services/actor";
import { addDaysYmd, easternYmd } from "@/lib/services/dispatch";
import { currentEntry, timesheet, weekStart } from "@/lib/services/time-clock";
import { db } from "@/lib/db";
import { requireUser } from "@/lib/session";
import { FilterSelect } from "../schedule/filters";
import { deleteTimeEntryAction, saveTimeEntryAction } from "../time-actions";

export const metadata: Metadata = { title: "Timesheets" };

const DOW = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", day: "numeric" });
const TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const HHMM = new Intl.DateTimeFormat("en-GB", { timeZone: "America/New_York", hour: "2-digit", minute: "2-digit", hour12: false });

function EntryFields({ people, v }: { people: { id: string; name: string }[]; v: { userId: string; date: string; startTime: string; endTime: string; note: string } }) {
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="label">Who</span>
        <select name="userId" className="input" defaultValue={v.userId}>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="label">Date</span>
          <input type="date" name="date" className="input" defaultValue={v.date} required />
        </label>
        <label className="block">
          <span className="label">In</span>
          <input type="time" name="startTime" className="input" defaultValue={v.startTime} required />
        </label>
        <label className="block">
          <span className="label">Out</span>
          <input type="time" name="endTime" className="input" defaultValue={v.endTime} required />
        </label>
      </div>
      <p className="text-xs text-gray-600">An out time earlier than the in time means the next morning.</p>
      <label className="block">
        <span className="label">Note (optional)</span>
        <input name="note" className="input" defaultValue={v.note} />
      </label>
    </div>
  );
}

export default async function TimesheetsPage({ searchParams }: PageProps<"/timesheets">) {
  const user = await requireUser();
  const sp = await searchParams;
  const owner = isOwner(user);
  const now = new Date();
  const today = easternYmd(now);
  const week = weekStart(typeof sp.week === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.week) ? sp.week : today);
  const who = owner && typeof sp.user === "string" ? sp.user : null;
  const [sheet, open, mineToday, people] = await Promise.all([
    timesheet(user, { week, userId: who }, now),
    currentEntry(user),
    timesheet(user, { week: today, userId: user.id }, now),
    owner ? db.user.findMany({ where: { active: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }) : Promise.resolve([]),
  ]);
  const q = (w: string) => `/timesheets?week=${w}${who ? `&user=${who}` : ""}`;
  const grand = sheet.people.reduce((s, p) => s + p.totalMinutes, 0);

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Timesheets</h1>
          <p className="text-sm text-gray-600">{owner ? "Hours on the clock for everyone. Hours count on the day they start." : "Your hours on the clock."}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {owner && <FilterSelect name="user" label="Person" options={[{ value: "", label: "Everyone" }, ...people.map((p) => ({ value: p.id, label: p.name }))]} />}
          <Link href={q(addDaysYmd(week, -7))} className="btn-secondary" aria-label="Previous week">
            ‹
          </Link>
          <Link href={q(weekStart(today))} className="btn-secondary">
            This week
          </Link>
          <Link href={q(addDaysYmd(week, 7))} className="btn-secondary" aria-label="Next week">
            ›
          </Link>
          <a href={`/timesheets/csv?week=${week}${who ? `&user=${who}` : ""}`} className="btn-secondary">
            Download CSV
          </a>
          {owner && (
            <FormDialog button="+ Add entry" className="btn-primary" title="Add a time entry" action={saveTimeEntryAction.bind(null, null)}>
              <EntryFields people={people} v={{ userId: who ?? user.id, date: today, startTime: "08:00", endTime: "16:30", note: "" }} />
            </FormDialog>
          )}
        </div>
      </div>

      <ClockBar openSince={open?.start ?? null} todayMinutes={mineToday.people[0]?.days[today] ?? 0} now={now} />

      <section aria-label="Week" className="card overflow-x-auto">
        <h2 className="border-b px-4 py-3 text-base">Week of {formatYmd(week)}</h2>
        {sheet.people.length === 0 ? (
          <p className="p-4 text-sm text-gray-600">Nobody was on the clock this week.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">Person</th>
                {sheet.days.map((d) => (
                  <th key={d} className={`px-3 py-2 text-right font-medium ${d === today ? "text-ink" : ""}`}>
                    {DOW.format(new Date(`${d}T12:00:00Z`))}
                  </th>
                ))}
                <th className="px-4 py-2 text-right font-medium">Total</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {sheet.people.map((p) => (
                <tr key={p.userId}>
                  <td className="px-4 py-2 font-medium">
                    {p.name}
                    {p.open && <span className="ml-2 text-xs font-normal text-emerald-700">on the clock</span>}
                  </td>
                  {sheet.days.map((d) => (
                    <td key={d} className="px-3 py-2 text-right tabular-nums">
                      {p.days[d] ? (p.days[d]! / 60).toFixed(2) : ""}
                    </td>
                  ))}
                  <td className="px-4 py-2 text-right font-medium tabular-nums">{(p.totalMinutes / 60).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
            {sheet.people.length > 1 && (
              <tfoot className="border-t font-medium">
                <tr>
                  <td className="px-4 py-2" colSpan={8}>
                    Everyone
                  </td>
                  <td className="px-4 py-2 text-right tabular-nums">{(grand / 60).toFixed(2)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        )}
      </section>

      {sheet.entries.length > 0 && (
        <section aria-label="Entries" className="card">
          <h2 className="border-b px-4 py-3 text-base">Entries</h2>
          <ul className="divide-y">
            {sheet.entries.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                <div>
                  <span className="font-medium">{e.name}</span>{" "}
                  <span className="text-gray-700">
                    {formatYmd(easternYmd(e.start))}, {TIME.format(e.start)} to {e.end ? TIME.format(e.end) : "now"} ({hoursLabel(e.minutes)})
                  </span>
                  {e.note && <span className="block text-gray-600">{e.note}</span>}
                  {e.editedByName && <span className="block text-xs text-gray-500">Changed by {e.editedByName}</span>}
                </div>
                {owner && (
                  <span className="flex gap-2">
                    <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title="Edit time entry" action={saveTimeEntryAction.bind(null, e.id)}>
                      <EntryFields people={people} v={{ userId: e.userId, date: easternYmd(e.start), startTime: HHMM.format(e.start), endTime: e.end ? HHMM.format(e.end) : HHMM.format(now), note: e.note }} />
                    </FormDialog>
                    <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" label={`Delete entry for ${e.name}`} ask="Delete this time entry?" action={deleteTimeEntryAction.bind(null, e.id)}>
                      Delete
                    </ActionButton>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
