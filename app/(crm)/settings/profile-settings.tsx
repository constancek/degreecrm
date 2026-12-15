import { saveProfileAction } from "./app-settings-actions";
import { SavingForm } from "./saving-form";

type Me = {
  name: string;
  email: string;
  phone: string;
  address: string;
  emailSignature: string;
  calendarView: string;
  googleAppointments: boolean;
  googleJobs: boolean;
  google: string | null;
};

/** My profile: the signed-in person's own details. `bulldog` = they work in Bulldog's office. */
export function ProfileSettings({ me, bulldog }: { me: Me; bulldog: boolean }) {
  return (
    <SavingForm label="My profile" action={saveProfileAction}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="label">Name</span>
          <input name="name" className="input" required maxLength={100} defaultValue={me.name} autoComplete="name" />
        </label>
        <label className="block">
          <span className="label">Phone</span>
          <input name="phone" type="tel" className="input" defaultValue={me.phone} autoComplete="tel" />
        </label>
        <label className="block sm:col-span-2">
          <span className="label">Address</span>
          <input name="address" className="input" maxLength={300} defaultValue={me.address} autoComplete="street-address" />
        </label>
      </div>
      <p className="text-sm text-gray-600">
        You sign in with Google as {me.email}. Your password and 2-step sign-in are in your{" "}
        <a href="https://myaccount.google.com/security" target="_blank" rel="noreferrer" className="underline">
          Google account
        </a>
        . Choose your alerts under Notifications.
      </p>
      {bulldog ? (
        <>
          <label className="block">
            <span className="label">Email signature</span>
            <textarea name="emailSignature" className="input" rows={4} maxLength={2000} defaultValue={me.emailSignature} placeholder={`${me.name}\nBulldog Remodel Group`} />
            <span className="text-sm text-gray-600">Added at the end of the emails you send to customers. Automatic emails don&apos;t have it.</span>
          </label>
          <label className="block max-w-xs">
            <span className="label">Calendars open on</span>
            <select name="calendarView" className="input" defaultValue={me.calendarView}>
              <option value="month">Month</option>
              <option value="3day">3 Days</option>
            </select>
          </label>
          <fieldset className="space-y-2 text-sm">
            <legend className="mb-1 font-medium">Copy to my Google Calendar</legend>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="googleAppointments" defaultChecked={me.googleAppointments} /> Appointments assigned to me
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="googleJobs" defaultChecked={me.googleJobs} /> Job schedule days I&apos;m in charge of
            </label>
            <p className="text-gray-600">{me.google ? `Connected as ${me.google}. Switching one off takes the upcoming copies out of Google within a few minutes.` : "Connect Google Calendar under Connections first."}</p>
          </fieldset>
        </>
      ) : (
        <>
          <input type="hidden" name="emailSignature" value={me.emailSignature} />
          <input type="hidden" name="calendarView" value={me.calendarView} />
          {me.googleAppointments && <input type="hidden" name="googleAppointments" value="on" />}
          {me.googleJobs && <input type="hidden" name="googleJobs" value="on" />}
        </>
      )}
    </SavingForm>
  );
}
