"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { ErrorText } from "@/lib/client/use-keep-form";
import { deleteCalendarEventAction, saveCalendarEventAction, type EventResult } from "../../event-actions";

type Values = { title: string; date: string; startTime: string; endTime: string; userIds: string[]; location: string; notes: string };

export function EventForm({ eventId, values, people }: { eventId: string | null; values: Values; people: { id: string; name: string }[] }) {
  const router = useRouter();
  const [state, dispatch, pending] = useActionState((prev: EventResult, fd: FormData) => saveCalendarEventAction(eventId, prev, fd), undefined);
  const [, start] = useTransition();
  const [deleteError, setDeleteError] = useState<string>();
  const back = `/calendar?date=${state?.date ?? values.date}`;

  useEffect(() => {
    if (state?.ok) router.push(back);
  }, [state, back, router]);

  return (
    <form
      className="card mt-4 max-w-xl space-y-4 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        start(() => dispatch(fd));
      }}
    >
      <label className="block">
        <span className="label">Name</span>
        <input name="title" className="input" defaultValue={values.title} placeholder="Team meeting, training, time off…" required />
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="label">Date</span>
          <input type="date" name="date" className="input" defaultValue={values.date} required />
        </label>
        <label className="block">
          <span className="label">Starts</span>
          <input type="time" name="startTime" className="input" defaultValue={values.startTime} required />
        </label>
        <label className="block">
          <span className="label">Ends</span>
          <input type="time" name="endTime" className="input" defaultValue={values.endTime} required />
        </label>
      </div>
      <fieldset>
        <legend className="label">Who</legend>
        <div className="mt-1 flex flex-wrap gap-x-4 gap-y-2">
          {people.map((p) => (
            <label key={p.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="userIds" value={p.id} defaultChecked={values.userIds.includes(p.id)} />
              {p.name}
            </label>
          ))}
        </div>
      </fieldset>
      <label className="block">
        <span className="label">Location (optional)</span>
        <input name="location" className="input" defaultValue={values.location} />
      </label>
      <label className="block">
        <span className="label">Note (optional)</span>
        <textarea name="notes" className="input" rows={3} defaultValue={values.notes} />
      </label>
      <ErrorText text={state?.error ?? deleteError} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        {eventId ? (
          <button
            type="button"
            className="text-sm text-red-700 underline"
            onClick={async () => {
              if (!window.confirm("Delete this event?")) return;
              const r = await deleteCalendarEventAction(eventId);
              if (r?.error) setDeleteError(r.error);
              else router.push(`/calendar?date=${values.date}`);
            }}
          >
            Delete event
          </button>
        ) : (
          <span />
        )}
        <div className="flex gap-2">
          <Link href={`/calendar?date=${values.date}`} className="btn-secondary">
            Cancel
          </Link>
          <button className="btn-primary" disabled={pending}>
            {pending ? "Saving…" : "Save event"}
          </button>
        </div>
      </div>
      <p className="text-xs text-gray-500">Events are only on this calendar. Nobody gets a text, and nothing goes to Google Calendar.</p>
    </form>
  );
}
