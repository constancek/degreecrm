"use client";

import { useState } from "react";
import { ActionButton } from "@/components/ui/action-button";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { companyNotifyAction, emailSettingsAction, notifyPrefsAction, restoreTemplateAction, sendModeAction, templateAction } from "../message-actions";

const Ok = ({ text }: { text?: string }) =>
  text ? (
    <p role="status" className="text-sm text-emerald-700">
      {text}
    </p>
  ) : null;

type EmailSettingsValue = { sendMode: "test" | "live"; testEmails: string[]; testPhones: string[]; emailFrom: string; replyEmail: string; bccOnReceipt: string; textFrom: string; emailProblem: string | null };

/** Settings -> Email and texting: test mode, test recipients, sender, reply-to, receipt BCC. */
export function EmailSettings({ companyId, name, kind, value }: { companyId: string; name: string; kind: string; value: EmailSettingsValue }) {
  const { state, pending, onSubmit } = useKeepForm(emailSettingsAction.bind(null, companyId));
  const live = value.sendMode === "live";
  return (
    <section aria-label={`${name} email and texting`} className="card space-y-4 p-4">
      <h2 className="font-semibold">{name}</h2>
      <div className={`border p-3 text-sm ${live ? "border-emerald-300 bg-emerald-50" : "border-amber-300 bg-amber-50"}`}>
        <p className="font-semibold">{live ? "Live: customers get emails and texts" : "Test mode: only the test addresses and numbers below get emails and texts"}</p>
        <p className="mt-1">{live ? "Turn test mode back on to stop messages to customers while you try things." : "Everything else (customers, crew) is refused with a note, so nothing reaches a real customer by accident."}</p>
        <div className="mt-2">
          {live ? (
            <ActionButton ask={`Put ${name} back in test mode? Customers stop getting emails and texts.`} action={sendModeAction.bind(null, companyId, "test")}>
              Turn test mode on
            </ActionButton>
          ) : (
            <ActionButton className="btn-primary" ask={`Go live for ${name}? From now on customers and crew get the emails and texts the office sends, plus automations.`} action={sendModeAction.bind(null, companyId, "live")}>
              Go live
            </ActionButton>
          )}
        </div>
      </div>
      <form onSubmit={onSubmit} className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Test email addresses</span>
            <textarea name="testEmails" className="input" rows={2} defaultValue={value.testEmails.join(", ")} placeholder="you@example.com, office@example.com" />
          </label>
          <label className="block">
            <span className="label">Test mobile numbers</span>
            <textarea name="testPhones" className="input" rows={2} defaultValue={value.testPhones.join(", ")} placeholder="(513) 555-0100" />
          </label>
        </div>
        <label className="block">
          <span className="label">Send customer emails from</span>
          <input name="emailFrom" className="input" defaultValue={value.emailFrom} maxLength={200} placeholder={kind === "remodel" ? `${name} <hello@yourdomain.com>` : "Leave empty to use the app's sender"} />
          <span className="mt-1 block text-xs text-gray-500">The domain must be verified with the email service before emails can go out.</span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Reply email</span>
            <input name="replyEmail" className="input" type="email" defaultValue={value.replyEmail} maxLength={200} />
            <span className="mt-1 block text-xs text-gray-500">Customer replies go here.</span>
          </label>
          <label className="block">
            <span className="label">BCC on receipt</span>
            <input name="bccOnReceipt" className="input" type="email" defaultValue={value.bccOnReceipt} maxLength={200} />
            <span className="mt-1 block text-xs text-gray-500">Gets a copy of each payment receipt.</span>
          </label>
        </div>
        <p className="text-sm text-gray-600">
          Texts go from {value.textFrom || "no number yet"} (Settings → Crew paperwork).
          {value.emailProblem ? ` Email: ${value.emailProblem}.` : " Email is ready."}
        </p>
        <button className="btn-primary" disabled={pending}>
          Save
        </button>
        <Ok text={state?.ok} />
        <ErrorText text={state?.error} />
      </form>
    </section>
  );
}

type TemplateRow = { key: string; label: string; channel: "email" | "sms"; keywords: string[]; subject: string; body: string; edited: boolean };

/** Settings -> Message templates: pick one, edit it, restore the default (DripJobs "System Communication Templates"). */
export function TemplateSettings({ companyId, name, templates }: { companyId: string; name: string; templates: TemplateRow[] }) {
  const [key, setKey] = useState(templates[0]?.key ?? "");
  const t = templates.find((x) => x.key === key)!;
  return (
    <section aria-label={`${name} message templates`} className="card space-y-3 p-4">
      <h2 className="font-semibold">{name}</h2>
      <label className="block max-w-md">
        <span className="label">Template to edit</span>
        <select className="input" value={key} onChange={(e) => setKey(e.target.value)}>
          {templates.map((x) => (
            <option key={x.key} value={x.key}>
              {x.label}
              {x.edited ? " (edited)" : ""}
            </option>
          ))}
        </select>
      </label>
      <TemplateForm key={`${t.key}-${t.edited}-${t.body.length}`} companyId={companyId} t={t} />
    </section>
  );
}

function TemplateForm({ companyId, t }: { companyId: string; t: TemplateRow }) {
  const { state, pending, onSubmit } = useKeepForm(templateAction.bind(null, companyId, t.key));
  const [body, setBody] = useState(t.body);
  return (
    <form onSubmit={onSubmit} className="space-y-3">
      {t.channel === "email" && (
        <label className="block">
          <span className="label">Subject</span>
          <input name="subject" className="input" defaultValue={t.subject} maxLength={200} required />
        </label>
      )}
      <label className="block">
        <span className="label">{t.channel === "email" ? "Email" : "Text"}</span>
        <textarea name="body" className="input" rows={t.channel === "email" ? 10 : 4} value={body} onChange={(e) => setBody(e.target.value)} maxLength={t.channel === "email" ? 20_000 : 1600} required />
        {t.channel === "sms" && <span className="mt-1 block text-xs text-gray-500">{body.length} / 1600 characters</span>}
      </label>
      <p className="border border-sky-200 bg-sky-50 p-3 text-sm">
        <span className="font-semibold">Keywords: </span>
        {t.keywords.map((k) => `{${k}}`).join(" ")}
      </p>
      <p className="text-xs text-gray-500">A keyword with nothing to fill it (for example no phone on file) stays as written. The {"{…-button}"} keyword becomes a button in emails and the link in texts.</p>
      <div className="flex flex-wrap items-center gap-2">
        <button className="btn-primary" disabled={pending}>
          Save
        </button>
        {t.edited && (
          <ActionButton ask="Go back to the default wording?" action={restoreTemplateAction.bind(null, companyId, t.key)}>
            Restore default
          </ActionButton>
        )}
      </div>
      <Ok text={state?.ok} />
      <ErrorText text={state?.error} />
    </form>
  );
}

type NotifyRow = { key: string; label: string; help: string; companyOn: boolean; inApp: boolean; email: boolean; text: boolean };

/** Owner: DripJobs' per-event switches for one company. */
export function CompanyNotifySettings({ companyId, name, events }: { companyId: string; name: string; events: NotifyRow[] }) {
  const { state, pending, onSubmit } = useKeepForm(companyNotifyAction.bind(null, companyId));
  return (
    <section aria-label={`${name} notifications`} className="card p-4">
      <h2 className="font-semibold">{name}: enabled notifications</h2>
      <p className="mt-1 text-sm text-gray-600">Choose which events anyone at {name} hears about. Off means no bell, email or text for anyone.</p>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <ul className="space-y-2">
          {events.map((e) => (
            <li key={e.key}>
              <label className="flex items-start gap-3 text-sm">
                <input type="checkbox" name={`on.${e.key}`} defaultChecked={e.companyOn} className="mt-1" aria-label={`${e.label} (${name})`} />
                <span>
                  <span className="font-medium">{e.label}</span>
                  <span className="block text-gray-600">{e.help}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <button className="btn-primary" disabled={pending}>
          Save
        </button>
        <Ok text={state?.ok} />
        <ErrorText text={state?.error} />
      </form>
    </section>
  );
}

/** Everyone: how I hear about each event. */
export function MyNotifySettings({ events, email, phone }: { events: NotifyRow[]; email: string; phone: string | null }) {
  const { state, pending, onSubmit } = useKeepForm(notifyPrefsAction);
  return (
    <section aria-label="My notifications" className="card p-4">
      <h2 className="font-semibold">How I hear about them</h2>
      <p className="mt-1 text-sm text-gray-600">
        Email goes to {email}. Texts go to {phone || "your mobile number (none on your login yet)"}.
      </p>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <table className="w-full text-left text-sm">
          <thead className="border-b text-xs text-gray-500">
            <tr>
              <th className="py-1 pr-3">Event</th>
              <th className="px-2 py-1 text-center">In app</th>
              <th className="px-2 py-1 text-center">Email</th>
              <th className="px-2 py-1 text-center">Text</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {events.map((e) => (
              <tr key={e.key}>
                <td className="py-2 pr-3">{e.label}</td>
                {(["inApp", "email", "text"] as const).map((ch) => (
                  <td key={ch} className="px-2 py-2 text-center">
                    <input type="checkbox" name={`${ch}.${e.key}`} defaultChecked={e[ch]} aria-label={`${e.label}: ${ch === "inApp" ? "in app" : ch}`} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        <button className="btn-primary" disabled={pending}>
          Save
        </button>
        <Ok text={state?.ok} />
        <ErrorText text={state?.error} />
      </form>
    </section>
  );
}
