"use client";

import { useMemo, useState } from "react";
import { Modal } from "@/lib/client/modal";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { typeColor, type EventType } from "@/lib/app-settings";
import { ESTIMATE_TYPE } from "@/lib/appointment-types";
import { ColorPicker } from "./color-picker";

type Result = { error?: string; ok?: string; conflicts?: string[] } | undefined;
type Person = { id: string; name: string };
type Contact = { id: string; name: string; detail: string; businessId: string | null };
export type NewAppointmentProps = {
  action: (prev: Result, fd: FormData) => Promise<Result>;
  contacts: Contact[];
  businesses: Person[];
  users: Person[];
  owners: Person[];
  sources: string[];
  me: string;
  day: string;
  smsTemplate: string;
  /** The owner's event types (Settings -> Calendars). */
  types: EventType[];
  /** On-Site Estimate: the confirmation boxes start ticked (Settings -> App defaults). */
  confirmEstimates?: boolean;
  /** Drip sequences of Estimate Scheduled, and whether drips are turned on. */
  drips?: { id: string; name: string; isDefault: boolean }[];
  dripsOn?: boolean;
  /** Started from a contact's page: the contact is set. */
  fixed?: { id: string; name: string };
  /** Button text (the contact page says "+ New Appointment"). */
  label?: string;
};

/** DripJobs "New Appointment ▾": pick an event type, then fill in its form. */
export function NewAppointment(props: NewAppointmentProps) {
  const [menu, setMenu] = useState(false);
  const [type, setType] = useState<string | null>(null);
  return (
    <div className="relative">
      <button type="button" className="btn-primary" aria-expanded={menu} aria-haspopup="menu" onClick={() => setMenu((m) => !m)}>
        {props.label ?? "New Appointment"} ▾
      </button>
      {menu && (
        <div role="menu" aria-label="Event types" className="absolute right-0 z-30 mt-1 w-56 border border-gray-200 bg-white py-1 shadow-lg">
          {props.types.map(({ name: t }) => (
            <button
              key={t}
              type="button"
              role="menuitem"
              className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50"
              onClick={() => {
                setType(t);
                setMenu(false);
              }}
            >
              {t}
            </button>
          ))}
        </div>
      )}
      {type && (
        <Modal title={`New ${type}`} onClose={() => setType(null)} wide>
          <AppointmentForm key={type} type={type} {...props} onClose={() => setType(null)} />
        </Modal>
      )}
    </div>
  );
}

const plusHour = (t: string) => {
  const m = Math.min(Number(t.slice(0, 2)) * 60 + Number(t.slice(3)) + 60, 23 * 60 + 59);
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset className="space-y-3 border-t border-gray-200 pt-3">
      <legend className="pr-2 text-sm font-semibold text-gray-900">{title}</legend>
      {children}
    </fieldset>
  );
}

function AppointmentForm({
  type,
  action,
  contacts,
  businesses,
  users,
  owners,
  sources,
  me,
  day,
  smsTemplate,
  types,
  confirmEstimates = false,
  drips = [],
  dripsOn = false,
  fixed,
  onClose,
}: NewAppointmentProps & { type: string; onClose: () => void }) {
  const { state, pending, onSubmit } = useKeepForm<NonNullable<Result>>(action);
  const [edited, setEdited] = useState<unknown>(null);
  const conflicts = state?.conflicts?.length && edited !== state ? state.conflicts : null;
  const estimate = type === ESTIMATE_TYPE;
  const [kind, setKind] = useState<"individual" | "business">("individual");
  const [businessId, setBusinessId] = useState("");
  const [isNew, setIsNew] = useState(!fixed && contacts.length === 0);
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState(fixed?.id ?? "");
  const [start, setStart] = useState("07:00");
  const [end, setEnd] = useState("08:00");
  const [sms, setSms] = useState(estimate && confirmEstimates);
  const pool = useMemo(() => (kind === "business" ? contacts.filter((c) => c.businessId === businessId) : contacts), [kind, businessId, contacts]);
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (t ? pool.filter((c) => `${c.name} ${c.detail}`.toLowerCase().includes(t)) : pool).slice(0, 8);
  }, [q, pool]);
  const pickedName = contacts.find((c) => c.id === picked)?.name;

  return (
    <form onSubmit={onSubmit} onChange={() => state?.conflicts && setEdited(state)} className="mt-3 space-y-5">
      <input type="hidden" name="type" value={type} />

      {!fixed && (
        <Section title="Customer type">
          <div role="radiogroup" aria-label="Customer type" className="flex gap-5 text-sm">
            {(["individual", "business"] as const).map((k) => (
              <label key={k} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="customerType"
                  value={k}
                  checked={kind === k}
                  onChange={() => {
                    setKind(k);
                    setPicked("");
                  }}
                />
                {k === "individual" ? "Individual Customer" : "Business"}
              </label>
            ))}
          </div>
          {kind === "business" && (
            <label className="block">
              <span className="label">Business</span>
              <select
                name="businessId"
                className="input"
                value={businessId}
                onChange={(e) => {
                  setBusinessId(e.target.value);
                  setPicked("");
                }}
              >
                <option value="">Pick a business…</option>
                {businesses.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </Section>
      )}

      <Section title="Contact">
        {fixed ? (
          <p className="text-sm">
            <input type="hidden" name="customerId" value={fixed.id} />
            {fixed.name}
          </p>
        ) : (
          <>
            <div role="radiogroup" aria-label="Contact" className="flex gap-5 text-sm">
              <label className="flex items-center gap-2">
                <input type="radio" checked={!isNew} onChange={() => setIsNew(false)} disabled={!contacts.length} /> Existing contact
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={isNew} onChange={() => setIsNew(true)} /> New contact
              </label>
            </div>
            {isNew ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label>
                  <span className="label">First Name</span>
                  <input name="firstName" className="input" maxLength={100} />
                </label>
                <label>
                  <span className="label">Last Name</span>
                  <input name="lastName" className="input" maxLength={100} />
                </label>
                <label>
                  <span className="label">E-mail</span>
                  <input name="email" type="email" className="input" maxLength={200} />
                </label>
                <label>
                  <span className="label">Phone</span>
                  <input name="phone" type="tel" className="input" maxLength={40} />
                </label>
              </div>
            ) : (
              <div>
                <label className="block">
                  <span className="label">Find the contact</span>
                  <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone, email or street" />
                </label>
                <input type="hidden" name="customerId" value={picked} />
                <ul aria-label="Contacts found" className="mt-2 max-h-52 divide-y divide-gray-100 overflow-y-auto border border-gray-200">
                  {matches.map((c) => (
                    <li key={c.id}>
                      <label className={`flex cursor-pointer items-center gap-3 px-3 py-2 text-sm ${picked === c.id ? "bg-brand/10" : "hover:bg-gray-50"}`}>
                        <input type="radio" name="pickContact" checked={picked === c.id} onChange={() => setPicked(c.id)} />
                        <span>
                          <span className="font-medium text-gray-900">{c.name}</span>
                          {c.detail && <span className="block text-xs text-gray-500">{c.detail}</span>}
                        </span>
                      </label>
                    </li>
                  ))}
                  {!matches.length && (
                    <li className="px-3 py-2 text-sm text-gray-500">
                      {kind === "business" && !businessId ? "Pick the business first." : 'No match. Pick "New contact" to add them.'}
                    </li>
                  )}
                </ul>
                {pickedName && <p className="mt-1 text-xs text-gray-600">Picked: {pickedName}</p>}
              </div>
            )}
          </>
        )}
        {estimate && (
          <div className="grid gap-3 sm:grid-cols-2">
            <label>
              <span className="label">Lead source</span>
              <input name="source" className="input" list="appt-sources" maxLength={200} autoComplete="off" placeholder="Select a lead source…" />
              <datalist id="appt-sources">
                {sources.map((x) => (
                  <option key={x} value={x} />
                ))}
              </datalist>
            </label>
            <label>
              <span className="label">Deal Name</span>
              <input name="dealName" className="input" maxLength={200} placeholder="The contact's name if left blank" />
            </label>
            <label className="sm:col-span-2">
              <span className="label">Project Manager</span>
              <select name="ownerId" className="input" defaultValue="">
                <option value="">The contact&apos;s salesperson (or you)</option>
                {owners.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}
      </Section>

      <Section title="Event details">
        <ColorPicker value={typeColor(types, type)} />
        <label className="block">
          <span className="label">Assign To</span>
          <select name="userId" className="input" defaultValue={users.some((u) => u.id === me) ? me : ""}>
            <option value="">Nobody yet</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
      </Section>

      <Section title="Schedule">
        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            <span className="label">{estimate ? "Scheduled Date" : "Date"}</span>
            <input name="date" type="date" className="input" required defaultValue={day} />
          </label>
          <label>
            <span className="label">Start Time</span>
            <input
              name="start"
              type="time"
              className="input"
              required
              value={start}
              onChange={(e) => {
                setStart(e.target.value);
                if (e.target.value && e.target.value >= end) setEnd(plusHour(e.target.value));
              }}
            />
          </label>
          <label>
            <span className="label">End Time</span>
            <input name="end" type="time" className="input" required value={end} onChange={(e) => setEnd(e.target.value)} />
          </label>
        </div>
        <p className="text-xs text-gray-500">Appointment reminders follow the switch in Settings -&gt; Automatic messages.</p>
      </Section>

      <Section title="Appointment address">
        <p className="text-xs text-gray-500">Leave the street blank to use the contact&apos;s address on file.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="sm:col-span-2">
            <span className="label">Street</span>
            <input name="street" className="input" maxLength={200} />
          </label>
          <label className="sm:col-span-2">
            <span className="label">Address Line 2</span>
            <input name="unit" className="input" maxLength={60} placeholder="Apt, suite, etc. (optional)" />
          </label>
          <label>
            <span className="label">City</span>
            <input name="city" className="input" maxLength={100} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label>
              <span className="label">State</span>
              <input name="state" className="input" maxLength={2} />
            </label>
            <label>
              <span className="label">Zip</span>
              <input name="zip" className="input" maxLength={10} />
            </label>
          </div>
          <label className="sm:col-span-2">
            <span className="label">Appointment Details</span>
            <textarea name="details" className="input" rows={3} maxLength={5000} />
          </label>
        </div>
      </Section>

      <Section title="Communication">
        <div className="flex flex-wrap gap-5 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="sendEmail" /> Send Email
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="sendSms" checked={sms} onChange={(e) => setSms(e.target.checked)} /> Send SMS
          </label>
        </div>
        {sms && (
          <label className="block">
            <span className="label">SMS Message</span>
            <textarea name="smsBody" className="input" rows={4} maxLength={1000} defaultValue={smsTemplate} />
          </label>
        )}
        <p className="text-xs text-gray-500">
          The email uses the Appointment Email template (Settings -&gt; Templates). Keywords in {"{braces}"} are filled in when it goes. While Bulldog is in test mode, messages
          only reach its test addresses.
        </p>
      </Section>

      {estimate && (
        <Section title="Drip">
          <label className="block">
            <span className="label">Start drip</span>
            <select name="drip" className="input" defaultValue="">
              <option value="">{drips.some((d) => d.isDefault) ? `${drips.find((d) => d.isDefault)!.name} (the stage's usual)` : "The stage's usual (none set)"}</option>
              {drips
                .filter((d) => !d.isDefault)
                .map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              <option value="none">No drip</option>
            </select>
          </label>
          {!dripsOn && <p className="text-xs text-gray-500">Drips are turned off in Settings -&gt; Automatic messages, so nothing goes out until they&apos;re on.</p>}
        </Section>
      )}

      {estimate && <p className="border border-sky-200 bg-sky-50 p-2 text-sm text-sky-950">By submitting this appointment, a deal will be created in Estimate Scheduled.</p>}
      <ErrorText text={state?.error} />
      {conflicts && (
        <div role="alert" aria-label="Conflicts" className="border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">This overlaps with:</p>
          <ul className="mt-1 list-disc pl-5">
            {conflicts.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="mt-1">Change the time or the person, or save it anyway.</p>
          <input type="hidden" name="force" value="1" />
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          Close
        </button>
        <button className="btn-primary" disabled={pending || (!isNew && !picked)}>
          {pending ? "Saving…" : conflicts ? "Save anyway" : estimate ? "Schedule" : "Save"}
        </button>
      </div>
    </form>
  );
}
