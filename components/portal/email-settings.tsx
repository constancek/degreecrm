"use client";

// Email Settings (DripJobs-style): three switches. All emails = every automatic email; job related = reminders;
// marketing = follow-up drips and newsletters. Proposals, invoices and receipts the office sends still come.

import { useActionState, useState } from "react";
import { IconChevron, IconInfo, IconMail } from "./icons";

export type EmailChoices = { all: boolean; job: boolean; marketing: boolean };
type State = { ok?: string; error?: string } | undefined;

const ROWS = [
  { key: "all", label: "Unsubscribe from all emails", tag: "Affects everything", more: "Stops every automatic email from us: follow-ups, newsletters and reminders. Proposals, invoices and receipts for work you asked for still come by email." },
  { key: "job", label: "Unsubscribe from job related messages", more: "Appointment, job and payment reminders." },
  { key: "marketing", label: "Unsubscribe from marketing emails", more: "Follow-up emails, newsletters and announcements." },
] as const;

export function EmailSettings({ company, values, action }: { company: string; values: EmailChoices; action: (prev: State, fd: FormData) => Promise<State> }) {
  const [state, submit, pending] = useActionState(action, undefined);
  const [v, setV] = useState(values);
  const [open, setOpen] = useState<string>("");
  return (
    <form action={submit} className="mx-auto max-w-3xl">
      <div className="text-center">
        <span className="mx-auto flex size-28 items-center justify-center rounded-full bg-violet-100 text-violet-600">
          <IconMail className="size-12" />
        </span>
        <h1 className="mt-5 text-3xl font-bold text-gray-900">Do you want to unsubscribe?</h1>
        <p className="mt-2 text-gray-600">If you unsubscribe, you will stop receiving our emails.</p>
      </div>
      <div className="mt-6 flex gap-3 rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
        <IconInfo className="mt-0.5 size-5 shrink-0 text-blue-600" />
        <div>
          <p className="font-semibold">Need help?</p>
          <p className="mt-0.5 text-blue-800">If you have questions about our communication preferences or need assistance, please contact {company}.</p>
        </div>
      </div>
      <ul className="mt-4 space-y-3">
        {ROWS.map((r) => {
          const on = v[r.key];
          return (
            <li key={r.key} className={`rounded-xl border ${r.key === "all" ? "border-red-200 bg-red-50/60" : "border-gray-200 bg-white"}`}>
              <div className="flex items-center gap-3 px-4 py-3">
                <input type="hidden" name={r.key} value={on ? "on" : ""} />
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={r.label}
                  onClick={() => setV((x) => ({ ...x, [r.key]: !on }))}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition ${on ? "bg-red-500" : "bg-gray-300"}`}
                >
                  <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all ${on ? "left-[1.375rem]" : "left-0.5"}`} />
                </button>
                <span className="flex flex-1 flex-wrap items-center gap-2 text-sm font-semibold text-gray-900">
                  {r.label}
                  {"tag" in r && <span className="rounded-full border border-red-200 bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-700">{r.tag}</span>}
                </span>
                <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${on ? "bg-red-100 text-red-700" : "bg-emerald-100 text-emerald-700"}`}>{on ? "Unsubscribed" : "Subscribed"}</span>
                <button type="button" aria-label={`More about: ${r.label}`} aria-expanded={open === r.key} onClick={() => setOpen(open === r.key ? "" : r.key)} className="rounded p-1 text-gray-500 hover:bg-gray-100">
                  <IconChevron className={`size-4 transition ${open === r.key ? "rotate-180" : ""}`} />
                </button>
              </div>
              {open === r.key && <p className="border-t border-gray-100 px-4 py-3 text-sm text-gray-600">{r.more}</p>}
            </li>
          );
        })}
      </ul>
      <div className="mt-6 flex justify-center gap-3">
        <button type="submit" disabled={pending} className="rounded-lg bg-emerald-500 px-6 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-600 disabled:opacity-60">
          {pending ? "Saving…" : "Save Settings"}
        </button>
        <button type="button" onClick={() => setV(values)} className="rounded-lg bg-gray-200 px-6 py-2.5 text-sm font-semibold text-gray-700 hover:bg-gray-300">
          Cancel
        </button>
      </div>
      {state?.ok && (
        <p role="status" className="mt-4 text-center text-sm font-medium text-emerald-700">
          {state.ok}
        </p>
      )}
      {state?.error && (
        <p role="alert" className="mt-4 text-center text-sm text-red-700">
          {state.error}
        </p>
      )}
    </form>
  );
}
