/** On the change forms: tick to email / text the customer the time as saved. Unticked = nothing is sent. */
export function TellCustomer({ changing }: { changing: boolean }) {
  return (
    <fieldset className="sm:col-span-2">
      <legend className="label">Tell the customer</legend>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="tellEmail" /> Send Email
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" name="tellSms" /> Send SMS
        </label>
      </div>
      <p className="mt-1 text-xs text-gray-500">
        Nothing is sent unless you tick one.{changing ? " A new date or time uses the Appointment Re-Scheduled template; otherwise it's the confirmation." : ""} Wording: Settings -&gt; Message templates.
      </p>
    </fieldset>
  );
}
