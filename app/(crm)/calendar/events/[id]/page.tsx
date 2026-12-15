import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { runsService } from "@/lib/services/actor";
import { NotFoundError } from "@/lib/services/actor";
import { calendarEventForm } from "@/lib/services/calendar-events";
import { calendarUsers } from "@/lib/services/calendar";
import { easternYmd } from "@/lib/services/dispatch";
import { requireUser } from "@/lib/session";
import { EventForm } from "./event-form";

export const metadata: Metadata = { title: "Calendar event" };

const TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", hour: "numeric", minute: "2-digit" });
const HOUR = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

export default async function CalendarEventPage({ params, searchParams }: PageProps<"/calendar/events/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  const office = runsService(user);
  const people = await calendarUsers(user);
  const isNew = id === "new";
  if (isNew && !office) notFound();

  let ev: Awaited<ReturnType<typeof calendarEventForm>> | null = null;
  if (!isNew) {
    try {
      ev = await calendarEventForm(user, id);
    } catch (err) {
      if (err instanceof NotFoundError) notFound();
      throw err;
    }
  }
  const date = typeof sp.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : easternYmd(new Date());

  if (ev && !office) {
    const names = people.filter((p) => ev.userIds.includes(p.id)).map((p) => p.name);
    return (
      <main className="p-4 sm:p-6">
        <Link href={`/calendar?date=${ev.date}`} className="text-sm text-gray-600 underline">
          ← Calendar
        </Link>
        <section className="card mt-4 max-w-xl space-y-2 p-4">
          <h1 className="text-xl font-semibold">{ev.title}</h1>
          <p>
            {TIME.format(ev.start)} – {HOUR.format(ev.end)}
          </p>
          {ev.location && <p className="text-sm text-gray-700">{ev.location}</p>}
          {names.length > 0 && <p className="text-sm text-gray-700">With {names.join(", ")}</p>}
          {ev.notes && <p className="whitespace-pre-wrap text-sm text-gray-700">{ev.notes}</p>}
        </section>
      </main>
    );
  }

  return (
    <main className="p-4 sm:p-6">
      <Link href={`/calendar?date=${ev?.date ?? date}`} className="text-sm text-gray-600 underline">
        ← Calendar
      </Link>
      <h1 className="mt-2 text-2xl font-semibold">{ev ? "Edit event" : "New event"}</h1>
      <p className="text-sm text-gray-600">For meetings, training, time off and anything else that isn&apos;t a customer visit.</p>
      <EventForm
        eventId={ev?.id ?? null}
        people={people.map((p) => ({ id: p.id, name: p.name }))}
        values={
          ev
            ? { title: ev.title, date: ev.date, startTime: ev.startTime, endTime: ev.endTime, userIds: ev.userIds, location: ev.location, notes: ev.notes }
            : { title: "", date, startTime: "09:00", endTime: "10:00", userIds: [user.id], location: "", notes: "" }
        }
      />
    </main>
  );
}
