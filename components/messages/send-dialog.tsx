"use client";

import { useState } from "react";
import { FormDialog } from "@/components/ui/form-dialog";
import { tomorrowAt8 } from "@/lib/eastern";

type Result = { error?: string; ok?: string } | undefined;
export type Composed = { to: string; subject: string; body: string; pdf: boolean; testMode: boolean; problems: string[]; amountCents?: number | null; laterAt?: string };

/** "Email" / "Text" buttons: the template filled in, editable, sent now or at a set time (Eastern). */
export function SendDialog({ channel, noun, composed, action, primary }: { channel: "email" | "sms"; noun: string; composed: Composed; action: (prev: Result, fd: FormData) => Promise<Result>; primary?: boolean }) {
  const email = channel === "email";
  return (
    <FormDialog button={email ? `Email ${noun}` : `Text ${noun}`} title={email ? `Email the ${noun}` : `Text the ${noun}`} submit="Send" className={primary ? "btn-primary" : "btn-secondary"} wide action={action}>
      <SendFields channel={channel} composed={composed} />
    </FormDialog>
  );
}

export function SendFields({ channel, composed }: { channel: "email" | "sms"; composed: Composed }) {
  const email = channel === "email";
  const [when, setWhen] = useState<"now" | "later">("now");
  const [body, setBody] = useState(composed.body);
  return (
    <>
      <input type="hidden" name="channel" value={channel} />
      {composed.problems.length > 0 && (
        <ul role="note" aria-label="Before you send" className="space-y-1 border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          {composed.problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      <div className={email ? "grid gap-3 sm:grid-cols-2" : ""}>
        <label className="block">
          <span className="label">{email ? "To (email)" : "To (mobile number)"}</span>
          <input name="to" className="input" defaultValue={composed.to} required maxLength={200} inputMode={email ? "email" : "tel"} />
        </label>
        {email && (
          <label className="block">
            <span className="label">CC (optional)</span>
            <input name="cc" className="input" maxLength={500} placeholder="Separate with commas" />
          </label>
        )}
      </div>
      {composed.amountCents != null && (
        <div>
          <label className="block">
            <span className="label">Amount to ask for ($)</span>
            <input name="amount" className="input w-40" inputMode="decimal" required defaultValue={(composed.amountCents / 100).toFixed(2)} />
          </label>
          <p className="mt-1 text-xs text-gray-500">Goes into the message where it says {"{payment-request-amount}"}.</p>
        </div>
      )}
      {email && (
        <label className="block">
          <span className="label">Subject</span>
          <input name="subject" className="input" defaultValue={composed.subject} required maxLength={200} />
        </label>
      )}
      <label className="block">
        <span className="label">Message</span>
        <textarea name="body" className="input" rows={email ? 10 : 4} value={body} onChange={(e) => setBody(e.target.value)} required maxLength={email ? 20_000 : 1600} />
        <span className="mt-1 block text-xs text-gray-500">
          {email ? "The {…-button} keyword becomes a button to the private link." : `${body.length} / 1600 characters. The {…-button} keyword becomes the link.`}
        </span>
      </label>
      {email && composed.pdf && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="attachPdf" defaultChecked /> Attach the PDF
        </label>
      )}
      <fieldset className="flex flex-wrap items-center gap-4 text-sm">
        <legend className="label">When</legend>
        <label className="flex items-center gap-2">
          <input type="radio" name="when" value="now" checked={when === "now"} onChange={() => setWhen("now")} /> Send now
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" name="when" value="later" checked={when === "later"} onChange={() => setWhen("later")} /> Send later
        </label>
        {when === "later" && <input type="datetime-local" name="sendAt" aria-label="Send at (Eastern time)" className="input w-auto" defaultValue={composed.laterAt ?? tomorrowAt8()} required />}
      </fieldset>
    </>
  );
}
