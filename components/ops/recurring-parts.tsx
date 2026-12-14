"use client";

import { bookRecurringVisitAction, recurringVisitAction, startRecurringAction, stopRecurringAction } from "@/app/(crm)/customer-actions";
import { ActionButton } from "@/components/ui/action-button";
import { Field, FormDialog } from "@/components/ui/form-dialog";
import { REPEAT_LABEL, REPEAT_RULES } from "@/lib/repeat";
import { TRADES } from "@/lib/stages";

const link = "text-sm text-brand underline disabled:opacity-50 pointer-coarse:py-2";
const RULES = REPEAT_RULES.filter((r) => r !== "daily" && r !== "weekdays");

export function StartRecurringButton({ customerId, properties, today }: { customerId: string; properties: { id: string; street: string }[]; today: string }) {
  return (
    <FormDialog button="Set up recurring work" title="Set up recurring work" submit="Save" action={startRecurringAction.bind(null, customerId)}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="What's the work?" name="title" wide required maxLength={200} placeholder="e.g. Filter change" />
        <label>
          <span className="label">Trade</span>
          <select name="trade" className="input" defaultValue="hvac">
            {TRADES.map((x) => (
              <option key={x.id} value={x.id}>
                {x.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">Address</span>
          <select name="propertyId" className="input">
            {properties.map((p) => (
              <option key={p.id} value={p.id}>
                {p.street}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="label">How often</span>
          <select name="rule" className="input" defaultValue="every3months">
            {RULES.map((r) => (
              <option key={r} value={r}>
                {REPEAT_LABEL[r]}
              </option>
            ))}
          </select>
        </label>
        <Field label="First visit" name="startsOn" type="date" required defaultValue={today} />
        <Field label="Last day (blank = keeps going)" name="endsOn" type="date" />
        <Field label="Notes" name="notes" wide maxLength={2000} />
      </div>
      <p className="text-sm text-gray-600">Each visit shows as due on the Service plans page. Booking one starts a lead; nothing is texted or charged until you do.</p>
    </FormDialog>
  );
}

export function RecurringVisitButtons({ id, leadId }: { id: string; leadId: string | null }) {
  return (
    <span className="flex flex-wrap gap-x-4 gap-y-1">
      {leadId ? (
        <a href={`/leads/${leadId}`} className={link}>
          Open lead
        </a>
      ) : (
        <>
          <ActionButton className={link} ask="Start a lead for this visit? You'll book the time from the lead, and the usual booking texts apply." action={() => bookRecurringVisitAction(id)}>
            Book it
          </ActionButton>
          <ActionButton className={link} action={() => recurringVisitAction(id, "skip")}>
            Skip
          </ActionButton>
        </>
      )}
      <ActionButton className={link} action={() => recurringVisitAction(id, "done")}>
        Mark done
      </ActionButton>
    </span>
  );
}

export const UndoRecurringVisit = ({ id, skipped }: { id: string; skipped: boolean }) => (
  <ActionButton className={link} action={() => recurringVisitAction(id, skipped ? "unskip" : "not_done")}>
    {skipped ? "Undo skip" : "Not done"}
  </ActionButton>
);

export const StopRecurringButton = ({ id, title }: { id: string; title: string }) => (
  <ActionButton className={`${link} text-red-700`} label={`Stop ${title}`} ask={`Stop "${title}"? Visits not booked yet come off the list.`} action={() => stopRecurringAction(id)}>
    Stop
  </ActionButton>
);
