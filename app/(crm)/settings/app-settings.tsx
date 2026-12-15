import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import type { AppSettings } from "@/lib/app-settings";
import { ESTIMATE_TYPE, eventColorHex, eventColorName } from "@/lib/appointment-types";
import { PAY_METHODS, PAY_METHOD_LABEL } from "@/lib/invoice-labels";
import { ColorPicker } from "../appointments/color-picker";
import { deleteEventTypeAction, saveAppDefaultsAction, saveCalendarDisplayAction, saveEventTypeAction, saveGoogleColorAction } from "./app-settings-actions";
import { SavingForm } from "./saving-form";

type Company = { id: string; name: string; settings: AppSettings };
type Person = { id: string; name: string };

function Check({ name, on, title, help }: { name: string; on: boolean; title: string; help: string }) {
  return (
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" name={name} defaultChecked={on} className="mt-1" />
      <span>
        <span className="font-medium text-gray-900">{title}</span>
        <span className="block text-gray-600">{help}</span>
      </span>
    </label>
  );
}

/** Appointment event types with their colours, holidays, and what the job schedule shows. */
export function CalendarSettings({ company: c }: { company: Company }) {
  const s = c.settings;
  const rows = [...s.eventTypes.map((t) => ({ ...t, google: false })), { name: "Google Event", color: s.googleColor, google: true }];
  const small = "btn-secondary px-2 py-1 text-xs";
  return (
    <>
      <section aria-label={`${c.name} event types`} className="card space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="font-semibold">{c.name}: event types</h2>
            <p className="text-sm text-gray-600">What the office can schedule on the Appointments calendar. A new name also goes on the appointments that have it; a deleted type stays on them.</p>
          </div>
          <FormDialog button="+ New event type" className="btn-primary" title="New event type" action={saveEventTypeAction.bind(null, c.id, null)}>
            <label className="block">
              <span className="label">Name</span>
              <input name="name" className="input" required maxLength={60} />
            </label>
            <ColorPicker value="light_blue" />
          </FormDialog>
        </div>
        <ul className="divide-y text-sm">
          {rows.map((t) => (
            <li key={t.name} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="flex items-center gap-3">
                <span aria-hidden className="h-6 w-1.5" style={{ backgroundColor: eventColorHex(t.color) }} />
                <span className="font-medium">{t.name}</span>
                <span className="text-gray-600">{eventColorName(t.color)}</span>
              </span>
              <span className="flex gap-2">
                <FormDialog button="Edit" className={small} title={`Edit ${t.name}`} action={t.google ? saveGoogleColorAction.bind(null, c.id) : saveEventTypeAction.bind(null, c.id, t.name)}>
                  {t.google ? (
                    <p className="text-sm text-gray-600">Your own Google Calendar events on the Appointments calendar.</p>
                  ) : t.name === ESTIMATE_TYPE ? (
                    <>
                      <input type="hidden" name="name" value={t.name} />
                      <p className="text-sm text-gray-600">This one also makes the deal, so its name stays.</p>
                    </>
                  ) : (
                    <label className="block">
                      <span className="label">Name</span>
                      <input name="name" className="input" required maxLength={60} defaultValue={t.name} />
                    </label>
                  )}
                  <ColorPicker value={t.color} />
                </FormDialog>
                {!t.google && t.name !== ESTIMATE_TYPE && (
                  <ActionButton className={small} label={`Delete ${t.name}`} ask={`Stop offering ${t.name}? Appointments that have it keep it.`} action={deleteEventTypeAction.bind(null, c.id, t.name)}>
                    Delete
                  </ActionButton>
                )}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <SavingForm label={`${c.name}: holidays and job schedule`} action={saveCalendarDisplayAction.bind(null, c.id)}>
        <Check name="showHolidays" on={s.showHolidays} title="Show holidays by default" help="US holidays on Appointments and Job schedule. They don't stop anyone from scheduling, and each calendar still has its own Holidays switch." />
        <Check name="crewOnBanner" on={s.crewOnBanner} title="Add the crew's names to the job schedule" help="Under the title, when crew is picked for that day." />
        <Check name="totalOnBanner" on={s.totalOnBanner} title="Add the job total to the job schedule" help="Under the title. Everyone in the office sees it." />
      </SavingForm>
    </>
  );
}

function PersonSelect({ name, label, value, people }: { name: string; label: string; value: string; people: Person[] }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <select name={name} className="input" defaultValue={value}>
        <option value="">Nobody</option>
        {value && !people.some((p) => p.id === value) && <option value={value}>Someone who no longer works here</option>}
        {people.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Default times, who gets incoming leads, ways to pay, contact types. */
export function AppDefaultSettings({ company: c, people }: { company: Company; people: Person[] }) {
  const s = c.settings;
  return (
    <SavingForm label={`${c.name}: app defaults`} action={saveAppDefaultsAction.bind(null, c.id)}>
      <fieldset>
        <legend className="mb-2 font-medium">Schedule defaults</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="block">
            <span className="label">Job start time (blank = all day)</span>
            <input name="jobStartTime" type="time" className="input" defaultValue={s.jobStartTime} />
          </label>
          <label className="block">
            <span className="label">Send proposals later: tomorrow at</span>
            <input name="proposalSendTime" type="time" required className="input" defaultValue={s.proposalSendTime} />
          </label>
          <label className="block">
            <span className="label">Send invoices later: tomorrow at</span>
            <input name="invoiceSendTime" type="time" required className="input" defaultValue={s.invoiceSendTime} />
          </label>
        </div>
        <p className="mt-1 text-sm text-gray-600">What the form starts with. Nothing is sent until someone presses Send.</p>
      </fieldset>
      <fieldset>
        <legend className="mb-2 font-medium">Leads from booking forms</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          <PersonSelect name="salespersonId" label="Salesperson" value={s.salespersonId} people={people} />
          <PersonSelect name="projectManagerId" label="Project manager" value={s.projectManagerId} people={people} />
        </div>
        <p className="mt-1 text-sm text-gray-600">A contact who already has a salesperson keeps them. The project manager goes on the job made from the lead.</p>
      </fieldset>
      <fieldset>
        <legend className="mb-2 font-medium">Ways customers pay</legend>
        <div className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {PAY_METHODS.map((m) => (
            <label key={m} className="flex items-center gap-2">
              <input type="checkbox" name="payMethods" value={m} defaultChecked={s.payMethods.includes(m)} /> {PAY_METHOD_LABEL[m]}
            </label>
          ))}
        </div>
        <p className="mt-1 text-sm text-gray-600">Offered when you type in an invoice payment. Old payments keep what they have.</p>
      </fieldset>
      <label className="block max-w-md">
        <span className="label">More contact types, one per line</span>
        <textarea name="contactTypes" className="input" rows={3} defaultValue={s.contactTypes.join("\n")} placeholder={"Realtor\nProperty manager"} />
        <span className="text-sm text-gray-600">Besides Homeowner, Builder, Company and Other.</span>
      </label>
      <Check name="estimateConfirm" on={s.estimateConfirm} title="Start On-Site Estimates with the confirmation email and text ticked" help="The office can still untick them on each estimate." />
      <p className="text-sm text-gray-600">
        Elsewhere: lead sources (Lead sources), pausing drips and reminders (Automatic messages), countersigning (Proposal page).
      </p>
    </SavingForm>
  );
}
