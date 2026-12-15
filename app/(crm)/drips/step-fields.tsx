"use client";

import { useRef, useState } from "react";
import { DRIP_KEYWORDS, DRIP_METHODS, WAIT_UNITS, splitWait, type DripMethod } from "@/lib/auto-messages";
import { fillTemplate } from "@/lib/message-templates";

export type StepValues = { name: string; active: boolean; waitMinutes: number; method: string; subject: string; body: string; smsBody: string };

/** The Edit Drip / Add Drip form: name + Active, when to send, delivery method, subject and message, keywords, preview. */
export function StepFields({ step, sample }: { step?: StepValues; sample: Record<string, string> }) {
  const wait = splitWait(step?.waitMinutes ?? 1440);
  const [when, setWhen] = useState<"wait" | "now">(step && step.waitMinutes === 0 ? "now" : "wait");
  const [method, setMethod] = useState<DripMethod>((step?.method as DripMethod) ?? "email");
  const [subject, setSubject] = useState(step?.subject ?? "");
  const [body, setBody] = useState(step?.body ?? "");
  const [sms, setSms] = useState(step?.smsBody ?? "");
  const [preview, setPreview] = useState(false);
  const last = useRef<"subject" | "body" | "sms">("body");
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const smsRef = useRef<HTMLTextAreaElement>(null);
  const subjectRef = useRef<HTMLInputElement>(null);

  function insert(k: string) {
    const word = `{${k}}`;
    const target = last.current;
    const el = target === "subject" ? subjectRef.current : target === "sms" ? smsRef.current : bodyRef.current;
    const set = target === "subject" ? setSubject : target === "sms" ? setSms : setBody;
    const value = target === "subject" ? subject : target === "sms" ? sms : body;
    const at = el?.selectionStart ?? value.length;
    set(value.slice(0, at) + word + value.slice(el?.selectionEnd ?? at));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-4">
        <label className="block flex-1">
          <span className="label">Drip name</span>
          <input name="name" required maxLength={100} defaultValue={step?.name} placeholder="Drip name..." className="input mt-1 w-full" />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" name="active" defaultChecked={step?.active ?? true} /> Active
        </label>
      </div>

      <fieldset>
        <legend className="label">When to send</legend>
        <div role="radiogroup" aria-label="When to send" className="mt-1 flex gap-2">
          {(
            [
              ["wait", "Wait then send"],
              ["now", "Send immediately"],
            ] as const
          ).map(([v, l]) => (
            <label key={v} className={`cursor-pointer border px-3 py-1.5 text-sm ${when === v ? "border-brand bg-brand text-white" : "border-gray-300"}`}>
              <input type="radio" name="when" value={v} checked={when === v} onChange={() => setWhen(v)} className="sr-only" />
              {l}
            </label>
          ))}
        </div>
        {when === "wait" ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            <span>Wait</span>
            <input name="waitAmount" type="number" min={1} max={525600} defaultValue={wait.amount || 1} aria-label="Wait" className="input w-24" />
            <select name="waitUnit" defaultValue={wait.unit} aria-label="Wait unit" className="input w-auto">
              {WAIT_UNITS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
            <span>after the deal enters this stage</span>
          </div>
        ) : (
          <p className="mt-2 text-sm text-gray-600">Sends as soon as the deal enters this stage (texts wait for 9 am–8 pm, Monday–Saturday).</p>
        )}
      </fieldset>

      <p className="text-xs text-gray-600">Replies come back to the company&apos;s reply email and texting number, not to the person who wrote the drip.</p>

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
          </label>
        </>
      )}
      {method !== "email" && (
        <label className="block">
          <span className="label">Text message</span>
          <textarea ref={smsRef} name="smsBody" value={sms} onChange={(e) => setSms(e.target.value)} onFocus={() => (last.current = "sms")} rows={4} maxLength={1200} className="input mt-1 w-full" />
          <span className="text-xs text-gray-600">{sms.length}/1200. &quot;Reply STOP to opt out.&quot; is added if the text doesn&apos;t mention STOP.</span>
        </label>
      )}

      <details>
        <summary className="cursor-pointer text-sm font-medium">Keywords (click to insert)</summary>
        <div className="mt-2 flex flex-wrap gap-1">
          {DRIP_KEYWORDS.map((k) => (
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
