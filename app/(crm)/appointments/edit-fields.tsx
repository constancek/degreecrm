import { ColorPicker } from "./color-picker";
import { TellCustomer } from "./tell-customer";

/** Change an appointment: type, colour, person, time, address, details. The contact stays. */
export function EditAppointmentFields(p: {
  type: string;
  /** Names to pick from; the current one is always offered. */
  types: string[];
  color: string;
  userId: string;
  users: { id: string; name: string }[];
  date: string;
  start: string;
  end: string;
  address: { street: string; unit: string; city: string; state: string; zip: string };
  details: string;
}) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <label>
        <span className="label">Event type</span>
        <select name="type" className="input" defaultValue={p.type}>
          {[...new Set([p.type, ...p.types])].map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </label>
      <label>
        <span className="label">Assign To</span>
        <select name="userId" className="input" defaultValue={p.userId}>
          <option value="">Nobody yet</option>
          {p.users.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </label>
      <div className="sm:col-span-2">
        <ColorPicker value={p.color} />
      </div>
      <label>
        <span className="label">Date</span>
        <input name="date" type="date" className="input" required defaultValue={p.date} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label>
          <span className="label">Start Time</span>
          <input name="start" type="time" className="input" required defaultValue={p.start} />
        </label>
        <label>
          <span className="label">End Time</span>
          <input name="end" type="time" className="input" required defaultValue={p.end} />
        </label>
      </div>
      <label className="sm:col-span-2">
        <span className="label">Street</span>
        <input name="street" className="input" maxLength={200} defaultValue={p.address.street} />
      </label>
      <label className="sm:col-span-2">
        <span className="label">Address Line 2</span>
        <input name="unit" className="input" maxLength={60} defaultValue={p.address.unit} />
      </label>
      <label>
        <span className="label">City</span>
        <input name="city" className="input" maxLength={100} defaultValue={p.address.city} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label>
          <span className="label">State</span>
          <input name="state" className="input" maxLength={2} defaultValue={p.address.state} />
        </label>
        <label>
          <span className="label">Zip</span>
          <input name="zip" className="input" maxLength={10} defaultValue={p.address.zip} />
        </label>
      </div>
      <label className="sm:col-span-2">
        <span className="label">Appointment Details</span>
        <textarea name="details" className="input" rows={3} maxLength={5000} defaultValue={p.details} />
      </label>
      <TellCustomer changing />
    </div>
  );
}
