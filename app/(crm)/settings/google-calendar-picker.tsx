"use client";

import { useActionState } from "react";
import type { FormResult } from "@/lib/server/form";
import { setMyGoogleCalendarsAction } from "./calendar-actions";

type Cal = { id: string; name: string; primary: boolean };

export function GoogleCalendarPicker({ calendars, chosen }: { calendars: Cal[]; chosen: string[] }) {
  const [state, action, pending] = useActionState<FormResult, FormData>(setMyGoogleCalendarsAction, {});
  const others = calendars.filter((c) => !c.primary);
  return (
    <form action={action} className="mt-3 space-y-2" aria-label="Calendars to show">
      <h3 className="text-sm font-semibold">Calendars to show</h3>
      <p className="text-sm text-gray-600">
        Your main calendar always counts. Tick other Google calendars to show them as busy time and check new appointments against them. The CRM only ever writes to your main calendar.
      </p>
      {others.length === 0 ? (
        <p className="text-sm text-gray-500">No other calendars on this Google account.</p>
      ) : (
        <div className="grid gap-1 sm:grid-cols-2">
          {others.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="calendar" value={c.id} defaultChecked={chosen.includes(c.id)} />
              {c.name}
            </label>
          ))}
        </div>
      )}
      {others.length > 0 && (
        <div className="flex items-center gap-3">
          <button className="btn-secondary" disabled={pending}>
            Save calendars
          </button>
          {state?.error && <span role="alert" className="text-sm text-red-700">{state?.error}</span>}
          {state?.ok && <span className="text-sm text-green-700">{state?.ok}</span>}
        </div>
      )}
    </form>
  );
}
