import { REPEAT_LABEL, REPEAT_RULES } from "@/lib/repeat";
import { JOB_EVENT_LABEL, JOB_EVENT_TYPES } from "@/lib/services/job-schedule";

type Option = { id: string; name: string };
export type EventValue = { type: string; title: string; startDate: string; endDate: string; startTime: string; endTime: string; crewIds: string[]; userId: string | null; notes: string; calendarId?: string | null };

/** The fields for a day on the schedule. Plain inputs, so it works inside a FormDialog. */
export function EventFields({ v, crew, users, jobs, day, calendars = [], startTime = "" }: { v?: EventValue; crew: Option[]; users: Option[]; jobs?: { id: string; label: string }[]; day?: string; calendars?: Option[]; /** What a new item starts with (Settings -> App defaults); "" = all day. */ startTime?: string }) {
  return (
    <div className="space-y-4">
      {jobs && (
        <label className="block">
          <span className="label">Job</span>
          <select name="jobId" className="input" required defaultValue="">
            <option value="" disabled>
              Pick a job…
            </option>
            {jobs.map((j) => (
              <option key={j.id} value={j.id}>
                {j.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="label">What</span>
          <select name="type" className="input" defaultValue={v?.type ?? "work"}>
            {JOB_EVENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {JOB_EVENT_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Title (optional)</span>
          <input name="title" className="input" defaultValue={v?.title} maxLength={200} placeholder="e.g. Demo and haul away" />
        </label>
        <label>
          <span className="label">First day</span>
          <input name="startDate" type="date" className="input" required defaultValue={v?.startDate ?? day} />
        </label>
        <label>
          <span className="label">Last day</span>
          <input name="endDate" type="date" className="input" defaultValue={v?.endDate ?? day} />
        </label>
        <label>
          <span className="label">Start time (blank = all day)</span>
          <input name="startTime" type="time" className="input" defaultValue={v ? v.startTime : startTime} />
        </label>
        <label>
          <span className="label">End time</span>
          <input name="endTime" type="time" className="input" defaultValue={v?.endTime} />
        </label>
      </div>
      {!v && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <span className="label">Repeat</span>
            <select name="repeat" className="input" defaultValue="none">
              <option value="none">Doesn&apos;t repeat</option>
              {REPEAT_RULES.map((r) => (
                <option key={r} value={r}>
                  {REPEAT_LABEL[r]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Repeat until</span>
            <input name="repeatUntil" type="date" className="input" />
          </label>
        </div>
      )}
      <fieldset>
        <legend className="label">Crew</legend>
        {crew.length === 0 ? (
          <p className="text-sm text-gray-500">No crew yet. Add them under Crew.</p>
        ) : (
          <div className="grid gap-1 sm:grid-cols-2">
            {crew.map((c) => (
              <label key={c.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="crewIds" value={c.id} defaultChecked={v?.crewIds.includes(c.id)} /> {c.name}
              </label>
            ))}
          </div>
        )}
      </fieldset>
      {calendars.length > 0 && (
        <label className="block">
          <span className="label">Calendar</span>
          <select name="calendarId" className="input" defaultValue={v?.calendarId ?? ""}>
            <option value="">No calendar</option>
            {calendars.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        <span className="label">Office person in charge</span>
        <select name="userId" className="input" defaultValue={v?.userId ?? ""}>
          <option value="">Nobody in particular</option>
          {users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="label">Notes</span>
        <textarea name="notes" className="input" rows={3} maxLength={5000} defaultValue={v?.notes} />
      </label>
      <p className="text-xs text-gray-500">
        Nothing is texted to the crew or the customer. The person in charge gets a copy in their Google Calendar if they&apos;ve connected it. Saving checks for
        double booking first.
      </p>
    </div>
  );
}
