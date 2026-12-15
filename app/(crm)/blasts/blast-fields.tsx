"use client";

import { useRef, useState } from "react";
import { DRIP_METHODS, type DripMethod } from "@/lib/auto-messages";
import { contactKindOptions } from "@/lib/customer-source";
import { fillTemplate } from "@/lib/message-templates";

export type BlastValues = { name: string; method: string; subject: string; body: string; smsBody: string; audience: { kind?: string; source?: string; ownerId?: string; tag?: string; withBusiness?: boolean } };

/** Keywords a blast can use (lib/services/blasts.ts BLAST_KEYWORDS; repeated here so this stays client-safe). */
const KEYWORDS = ["first-name", "last-name", "contact-name", "company-name", "company-phone", "company-website", "salesperson-name", "salesperson-first-name", "salesperson-email", "salesperson-phone", "view-proposals-button", "view-invoices-button"];

/** The Start Blast / Edit blast form: name, who gets it (contact-list filters), how, the message, keywords, preview. */
export function BlastFields({ blast, sample, sources, owners, kinds = [] }: { kinds?: string[]; blast?: BlastValues; sample: Record<string, string>; sources: string[]; owners: { id: string; name: string }[] }) {
  const a = blast?.audience ?? {};
  const [method, setMethod] = useState<DripMethod>((blast?.method as DripMethod) ?? "email");
  const [subject, setSubject] = useState(blast?.subject ?? "");
  const [body, setBody] = useState(blast?.body ?? "");
  const [sms, setSms] = useState(blast?.smsBody ?? "");
  const [preview, setPreview] = useState(false);
  const last = useRef<"subject" | "body" | "sms">("body");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const smsRef = useRef<HTMLTextAreaElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);

  function insert(k: string) {
    const word = `{${k}}`;
    const target = method === "sms" ? "sms" : method === "email" && last.current === "sms" ? "body" : last.current;
    const el = target === "subject" ? subjectRef.current : target === "sms" ? smsRef.current : bodyRef.current;
    const set = target === "subject" ? setSubject : target === "sms" ? setSms : setBody;
    const value = target === "subject" ? subject : target === "sms" ? sms : body;
    const at = el?.selectionStart ?? value.length;
    set(value.slice(0, at) + word + value.slice(el?.selectionEnd ?? at));
  }

  return (
    <div className="space-y-4">
      <label className="block">
        <span className="label">Blast name</span>
        <input name="name" required maxLength={120} defaultValue={blast?.name} placeholder="Spring newsletter" className="input mt-1 w-full" />
        <span className="text-xs text-gray-600">For you only; contacts never see it.</span>
      </label>

      <fieldset className="border border-gray-200 p-3">
        <legend className="label px-1">Who gets it</legend>
        <p className="mb-2 text-xs text-gray-600">Active contacts of this company that match every filter you pick (leave them empty for everyone). Contacts who opted out of blasts are always skipped.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="label">Contact type</span>
            <select name="kind" defaultValue={a.kind ?? ""} className="input mt-1 w-full">
              <option value="">Any</option>
              {contactKindOptions(kinds, a.kind).map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Lead source</span>
            <select name="source" defaultValue={a.source ?? ""} className="input mt-1 w-full">
              <option value="">Any</option>
              {[...new Set([...(a.source ? [a.source] : []), ...sources])].map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Salesperson</span>
            <select name="ownerId" defaultValue={a.ownerId ?? ""} className="input mt-1 w-full">
              <option value="">Any</option>
              {owners.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            <span className="label">Tag</span>
            <input name="tag" defaultValue={a.tag ?? ""} maxLength={60} placeholder="Any" className="input mt-1 w-full" />
          </label>
        </div>
        <label className="mt-2 flex items-center gap-2 text-sm">
          <input type="checkbox" name="withBusiness" defaultChecked={!!a.withBusiness} /> Only contacts that belong to a business
        </label>
      </fieldset>

      <fieldset>
        <legend className="label">Delivery method</legend>
        <div role="radiogroup" aria-label="Delivery method" className="mt-1 flex gap-2">
          {DRIP_METHODS.map(([v, l]) => (
            <label key={v} className={`cursor-pointer border px-3 py-1.5 text-sm ${method === v ? "border-brand bg-brand text-white" : "border-gray-300"}`}>
              <input type="radio" name="method" value={v} checked={method === v} onChange={() => setMethod(v)} className="sr-only" />
              {l}
            </label>
          ))}
        </div>
      </fieldset>

      {method !== "sms" && (
        <>
          <label className="block">
            <span className="label">Subject</span>
            <input ref={subjectRef} name="subject" value={subject} onChange={(e) => setSubject(e.target.value)} onFocus={() => (last.current = "subject")} maxLength={200} className="input mt-1 w-full" />
          </label>
          <label className="block">
            <span className="label">Email message</span>
            <textarea ref={bodyRef} name="body" value={body} onChange={(e) => setBody(e.target.value)} onFocus={() => (last.current = "body")} rows={8} className="input mt-1 w-full" />
            <span className="text-xs text-gray-600">An unsubscribe link is added at the bottom of every email.</span>
          </label>
        </>
      )}
      {method !== "email" && (
        <label className="block">
          <span className="label">Text message</span>
          <textarea ref={smsRef} name="smsBody" value={sms} onChange={(e) => setSms(e.target.value)} onFocus={() => (last.current = "sms")} rows={4} maxLength={1000} className="input mt-1 w-full" />
          <span className="text-xs text-gray-600">{sms.length}/1000. &quot;Reply STOP to opt out.&quot; is added if the text doesn&apos;t mention STOP. Texts go out 9 am–8 pm, Monday–Saturday.</span>
        </label>
      )}

      <details>
        <summary className="cursor-pointer text-sm font-medium">Keywords (click to insert)</summary>
        <div className="mt-2 flex flex-wrap gap-1">
          {KEYWORDS.map((k) => (
            <button key={k} type="button" onClick={() => insert(k)} className="border border-gray-300 px-1.5 py-0.5 text-xs code hover:bg-gray-100">
              {`{${k}}`}
            </button>
          ))}
        </div>
      </details>

      <div>
        <button type="button" className="btn-secondary" onClick={() => setPreview((p) => !p)} aria-expanded={preview}>
          {preview ? "Hide preview" : "Preview"}
        </button>
        {preview && (
          <div role="region" aria-label="Preview" className="mt-2 space-y-2 border border-gray-200 bg-gray-50 p-3 text-sm">
            <p className="text-xs text-gray-600">With sample values:</p>
            {method !== "sms" && (
              <div>
                <p className="font-semibold">{fillTemplate(subject, sample)}</p>
                <p className="whitespace-pre-wrap">{fillTemplate(body, sample)}</p>
              </div>
            )}
            {method !== "email" && <p className="whitespace-pre-wrap border-t border-gray-200 pt-2">{fillTemplate(sms, sample)}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
