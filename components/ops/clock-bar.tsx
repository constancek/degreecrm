import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { hoursLabel } from "@/lib/format";
import { clockInAction, clockOutAction } from "@/app/(crm)/time-actions";

const TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

/** On or off the clock, with the one button that changes it. `todayMinutes` includes the open stretch. */
export function ClockBar({ openSince, todayMinutes, now }: { openSince: Date | null; todayMinutes: number; now: Date }) {
  return (
    <section aria-label="Time clock" className="card flex flex-wrap items-center justify-between gap-3 p-3">
      <div className="text-sm">
        {openSince ? (
          <p>
            <span className="font-medium">On the clock</span> since {TIME.format(openSince)}, {hoursLabel(Math.max(0, Math.round((now.getTime() - openSince.getTime()) / 60_000)))} so far
          </p>
        ) : (
          <p className="font-medium">Off the clock</p>
        )}
        <p className="text-gray-600">Today: {hoursLabel(todayMinutes)}</p>
      </div>
      {openSince ? (
        <FormDialog button="Clock out" className="btn-primary" title="Clock out" submit="Clock out" action={clockOutAction}>
          <label className="block">
            <span className="label">Note (optional)</span>
            <input name="note" className="input" placeholder="Lunch not taken, extra stop…" />
          </label>
        </FormDialog>
      ) : (
        <ActionButton className="btn-primary" action={clockInAction}>
          Clock in
        </ActionButton>
      )}
    </section>
  );
}
