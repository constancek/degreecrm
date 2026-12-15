import Link from "next/link";
import type { AutoConfig } from "@/lib/auto-messages";
import { FormDialog } from "@/components/ui/form-dialog";
import { SwitchButton } from "@/components/ui/switch-button";
import { autoOnAction, autoTimingAction } from "../drip-actions";

type Kind = { key: string; label: string; help: string; on: boolean };
const HOUR = (h: number) => `${h % 12 || 12}:00 ${h < 12 ? "am" : "pm"}`;

function timing(key: string, c: AutoConfig): string {
  const ch = (x: { email: boolean; sms: boolean }) => [x.email && "email", x.sms && "text"].filter(Boolean).join(" and ");
  switch (key) {
    case "appointment_reminders":
      return `${c.appointment_reminders.hoursBefore} hours before, by ${ch(c.appointment_reminders)}`;
    case "job_reminders":
      return `${c.job_reminders.daysBefore === 0 ? "On the start day" : `${c.job_reminders.daysBefore} day${c.job_reminders.daysBefore === 1 ? "" : "s"} before the start date`} from ${HOUR(c.job_reminders.sendHour)}, by ${ch(c.job_reminders)}`;
    case "invoice_reminders":
      return `${c.invoice_reminders.daysAfterDue} days after the due date, then every ${c.invoice_reminders.repeatDays} days, up to ${c.invoice_reminders.maxReminders}, by ${ch(c.invoice_reminders)}`;
    case "review_requests":
      return `${c.review_requests.daysAfter} day${c.review_requests.daysAfter === 1 ? "" : "s"} after the job is completed, by ${ch(c.review_requests)}`;
    case "change_request_replies":
      return `Right away, by ${ch(c.change_request_replies)}`;
    case "financing_updates":
      return "Right away, by email";
    default:
      return "";
  }
}

function Num({ name, label, value, min, max }: { name: string; label: string; value: number; min: number; max: number }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input name={name} type="number" min={min} max={max} defaultValue={value} className="input mt-1 w-28" />
    </label>
  );
}

/** Settings -> Automatic messages: one switch per kind, with its timing. */
export function AutoSettings({ companyId, name, kinds, config, reviewUrl, sendMode }: { companyId: string; name: string; kinds: Kind[]; config: AutoConfig; reviewUrl: string; sendMode: string }) {
  return (
    <section aria-label={`${name} automatic messages`} className="card space-y-3 p-4">
      <div>
        <h2 className="font-semibold">{name}: automatic messages</h2>
        <p className="mt-1 text-sm text-gray-600">
          Switch off a kind of message and nothing of that kind goes to any customer until it is back on. Each contact can also opt out (contact page, or the link in the emails). Reminders, drips and review requests go out 9 am–8 pm, Monday–Saturday. Wording: Settings -&gt;{" "}
          <Link href="/settings?section=templates" className="underline">
            Message templates
          </Link>
          .
        </p>
        {sendMode === "test" && <p className="mt-1 text-sm text-amber-800">In test mode: only the test addresses and numbers get them.</p>}
      </div>
      <ul className="divide-y divide-gray-200">
        {kinds.map((k) => {
          const c = k.key === "drips" ? null : config[k.key as keyof AutoConfig];
          return (
            <li key={k.key} aria-label={k.label} className="flex flex-wrap items-start justify-between gap-2 py-3">
              <div>
                <SwitchButton on={k.on} label={k.label} action={autoOnAction.bind(null, companyId, k.key as never)} />
                <p className="text-xs text-gray-600">{k.help}</p>
                {c && <p className="text-sm text-gray-800">{timing(k.key, config)}</p>}
                {k.key === "review_requests" && !reviewUrl && (
                  <p className="text-sm text-amber-800">
                    No review link yet: add it in{" "}
                    <Link href="/settings?section=proposal-page" className="underline">
                      Settings -&gt; Proposal page
                    </Link>{" "}
                    or none will go out.
                  </p>
                )}
              </div>
              {k.key === "drips" ? (
                <Link href="/drips" className="text-sm underline">
                  Edit drips
                </Link>
              ) : (
                c && k.key !== "financing_updates" && (
                  <FormDialog button={k.key === "change_request_replies" ? "Email or text" : "Timing"} title={k.key === "change_request_replies" ? `${k.label}: email or text` : `${k.label}: timing`} action={autoTimingAction.bind(null, companyId, k.key as never)}>
                    <div className="flex flex-wrap gap-4">
                      {k.key === "appointment_reminders" && <Num name="hoursBefore" label="Hours before" value={config.appointment_reminders.hoursBefore} min={1} max={168} />}
                      {k.key === "job_reminders" && (
                        <>
                          <Num name="daysBefore" label="Days before the start date" value={config.job_reminders.daysBefore} min={0} max={14} />
                          <label className="block">
                            <span className="label">Send from</span>
                            <select name="sendHour" defaultValue={config.job_reminders.sendHour} className="input mt-1 w-32">
                              {Array.from({ length: 14 }, (_, i) => i + 7).map((h) => (
                                <option key={h} value={h}>
                                  {HOUR(h)}
                                </option>
                              ))}
                            </select>
                          </label>
                        </>
                      )}
                      {k.key === "invoice_reminders" && (
                        <>
                          <Num name="daysAfterDue" label="Days after the due date" value={config.invoice_reminders.daysAfterDue} min={0} max={90} />
                          <Num name="repeatDays" label="Then every (days)" value={config.invoice_reminders.repeatDays} min={1} max={60} />
                          <Num name="maxReminders" label="Up to (reminders)" value={config.invoice_reminders.maxReminders} min={1} max={10} />
                        </>
                      )}
                      {k.key === "review_requests" && <Num name="daysAfter" label="Days after completed" value={config.review_requests.daysAfter} min={0} max={30} />}
                    </div>
                    <div className="flex gap-4 text-sm">
                      <label className="flex items-center gap-2">
                        <input type="checkbox" name="email" defaultChecked={c.email} /> Email
                      </label>
                      <label className="flex items-center gap-2">
                        <input type="checkbox" name="sms" defaultChecked={c.sms} /> Text
                      </label>
                    </div>
                  </FormDialog>
                )
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
