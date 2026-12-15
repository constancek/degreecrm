"use client";

import { useState } from "react";
import { FormDialog } from "@/components/ui/form-dialog";
import type { BookingLinkDraft } from "@/lib/services/booking-forms";
import { sendBookingLinkAction } from "../booking-form-actions";

/** "Send booking link" (DripJobs "Send Booking URL"): pick a form, then email, text or both. */
export function SendBookingLink({ draft, to }: { draft: BookingLinkDraft; to?: { email: string | null; phone: string | null } }) {
  return (
    <FormDialog button="Send booking link" title="Send booking link" submit="Send" wide action={sendBookingLinkAction}>
      <Fields draft={draft} to={to} />
    </FormDialog>
  );
}

function Fields({ draft, to }: { draft: BookingLinkDraft; to?: { email: string | null; phone: string | null } }) {
  const [formId, setFormId] = useState(draft.forms[0]!.id);
  const [via, setVia] = useState<"email" | "sms" | "both">("both");
  const problems = [...new Set([...(via !== "sms" ? draft.email.problems : []), ...(via !== "email" ? draft.sms.problems : [])])];
  return (
    <>
      <label className="block">
        <span className="label">Booking form</span>
        <select name="formId" value={formId} onChange={(e) => setFormId(e.target.value)} className="input">
          {draft.forms.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <a href={draft.forms.find((f) => f.id === formId)!.url} target="_blank" rel="noreferrer" className="inline-block text-sm text-brand hover:underline">
        View booking page
      </a>
      <fieldset className="flex flex-wrap gap-4 text-sm">
        <legend className="label">Send by</legend>
        {([["email", "Email"], ["sms", "Text"], ["both", "Both"]] as const).map(([k, label]) => (
          <label key={k} className="flex items-center gap-2">
            <input type="radio" name="via" value={k} checked={via === k} onChange={() => setVia(k)} />
            {label}
          </label>
        ))}
      </fieldset>
      {problems.length > 0 && (
        <ul className="border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {via !== "email" && (
        <fieldset className="space-y-3 border border-gray-200 p-3">
          <legend className="px-1 text-sm font-semibold">Text message</legend>
          <label className="block">
            <span className="label">Phone number</span>
            <input name="phone" type="tel" required defaultValue={to?.phone ?? ""} className="input" />
          </label>
          <label className="block">
            <span className="label">Text</span>
            <textarea name="smsBody" required rows={3} maxLength={1600} defaultValue={draft.sms.body} className="input" />
          </label>
        </fieldset>
      )}
      {via !== "sms" && (
        <fieldset className="space-y-3 border border-gray-200 p-3">
          <legend className="px-1 text-sm font-semibold">Email</legend>
          <label className="block">
            <span className="label">Email address</span>
            <input name="email" type="email" required defaultValue={to?.email ?? ""} className="input" />
          </label>
          <label className="block">
            <span className="label">Subject</span>
            <input name="subject" required maxLength={200} defaultValue={draft.email.subject} className="input" />
          </label>
          <label className="block">
            <span className="label">Message</span>
            <textarea name="emailBody" required rows={8} defaultValue={draft.email.body} className="input" />
          </label>
        </fieldset>
      )}
      <p className="text-xs text-gray-600">{"{booking-form-link}"} becomes the link to the form you picked. Keep it in the message.</p>
    </>
  );
}
