"use client";

import { useState } from "react";
import { DAY_ORDER, DEFAULT_DESCRIPTION, DEFAULT_PHOTOS_LABEL, DEFAULT_TITLE, QUESTION_TYPES, WEEKDAYS, type BookingQuestion, type QuestionType } from "@/lib/booking-form";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";

type Result = { error?: string; ok?: string } | undefined;
type Settings = {
  name: string;
  slug: string;
  title: string;
  description: string;
  hideDetails: boolean;
  hideDates: boolean;
  allowPhotos: boolean;
  requirePhotos: boolean;
  photosLabel: string;
  showSocials: boolean;
  showCompany: boolean;
  leadSource: string;
  thankYouUrl: string;
  dripSequenceId: string | null;
  days: number[];
};

function Check({ name, label, ...rest }: { name: string; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" name={name} className="mt-0.5 size-4" {...rest} />
      {label}
    </label>
  );
}

export function BookingFormSettingsForm({ f, sequences, action }: { f: Settings; sequences: { id: string; name: string; isDefault: boolean; active: boolean }[]; action: (prev: Result, fd: FormData) => Promise<Result> }) {
  const { state, pending, onSubmit } = useKeepForm<{ error?: string; ok?: string }>(action);
  const [photos, setPhotos] = useState(f.allowPhotos);
  const [hideDates, setHideDates] = useState(f.hideDates);
  return (
    <form onSubmit={onSubmit} aria-label="Form settings" className="card space-y-4 p-4">
      <h3 className="font-semibold">Form settings</h3>
      <div className="grid gap-4 sm:grid-cols-2">
        <label>
          <span className="label">Form name</span>
          <input name="name" required maxLength={100} defaultValue={f.name} className="input" />
        </label>
        <label>
          <span className="label">Link name</span>
          <input name="slug" required maxLength={50} defaultValue={f.slug} className="input" aria-describedby="slug-hint" />
          <span id="slug-hint" className="mt-1 block text-xs text-gray-600">
            The last part of the link. Changing it breaks links and codes already shared.
          </span>
        </label>
        <label>
          <span className="label">Header title</span>
          <input name="title" maxLength={150} defaultValue={f.title} placeholder={DEFAULT_TITLE} className="input" />
        </label>
        <label>
          <span className="label">Lead source</span>
          <input name="leadSource" maxLength={60} defaultValue={f.leadSource} className="input" placeholder="Ask the customer" />
          <span className="mt-1 block text-xs text-gray-600">Fill this in to skip &ldquo;How did you hear about us?&rdquo;</span>
        </label>
        <label className="sm:col-span-2">
          <span className="label">Header description</span>
          <textarea name="description" rows={2} maxLength={1000} defaultValue={f.description} placeholder={DEFAULT_DESCRIPTION} className="input" />
        </label>
      </div>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="label">What the form shows</legend>
        <Check name="hideDetails" label="Hide service details" defaultChecked={f.hideDetails} />
        <Check name="hideDates" label="Hide appointment dates and time of day" checked={hideDates} onChange={(e) => setHideDates(e.target.checked)} />
        <Check name="showSocials" label="Show website and social media links" defaultChecked={f.showSocials} />
        <Check name="showCompany" label="Show company phone and address" defaultChecked={f.showCompany} />
        <Check name="allowPhotos" label="Let customers add photos" checked={photos} onChange={(e) => setPhotos(e.target.checked)} />
        {photos && <Check name="requirePhotos" label="Photos are required" defaultChecked={f.requirePhotos} />}
      </fieldset>
      {photos ? (
        <label className="block">
          <span className="label">Photos label</span>
          <input name="photosLabel" maxLength={200} defaultValue={f.photosLabel || DEFAULT_PHOTOS_LABEL} className="input" />
        </label>
      ) : (
        <input type="hidden" name="photosLabel" value={f.photosLabel} />
      )}
      {hideDates ? (
        f.days.map((d) => <input key={d} type="hidden" name="days" value={d} />)
      ) : (
        <fieldset>
          <legend className="label">Days customers can ask for</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {DAY_ORDER.map((d) => (
              <label key={d} className="flex items-center gap-2 text-sm">
                <input type="checkbox" name="days" value={d} defaultChecked={f.days.includes(d)} className="size-4" />
                {WEEKDAYS[d]}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <label>
          <span className="label">Drip sequence</span>
          <select name="dripSequenceId" defaultValue={f.dripSequenceId ?? ""} className="input">
            <option value="">The stage&apos;s default</option>
            {sequences.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
                {s.active ? "" : " (off)"}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-gray-600">Starts when a request comes in. Sequences on Estimate Requested.</span>
        </label>
        <label>
          <span className="label">Thank-you page (optional)</span>
          <input name="thankYouUrl" type="url" maxLength={500} defaultValue={f.thankYouUrl} className="input" placeholder="https://" />
          <span className="mt-1 block text-xs text-gray-600">Blank shows our own thank-you message.</span>
        </label>
      </div>
      <ErrorText text={state?.error} />
      <div className="flex items-center gap-3">
        <button className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
        {state?.ok && !pending && (
          <span role="status" className="text-sm text-green-700">
            Saved
          </span>
        )}
      </div>
    </form>
  );
}

/** Fields of the Add / Edit Question dialog. */
export function QuestionFields({ q }: { q?: BookingQuestion }) {
  const [type, setType] = useState<QuestionType>(q?.type ?? "short");
  return (
    <>
      <label className="block">
        <span className="label">Question</span>
        <input name="prompt" required maxLength={300} defaultValue={q?.prompt} className="input" />
      </label>
      <label className="block">
        <span className="label">Answer type</span>
        <select name="type" value={type} onChange={(e) => setType(e.target.value as QuestionType)} className="input">
          {Object.entries(QUESTION_TYPES).map(([k, label]) => (
            <option key={k} value={k}>
              {label}
            </option>
          ))}
        </select>
      </label>
      {type !== "short" && (
        <label className="block">
          <span className="label">Choices, one per line</span>
          <textarea name="choices" rows={5} defaultValue={q?.choices.join("\n")} className="input" />
        </label>
      )}
      <Check name="required" label="Required" defaultChecked={q?.required} />
    </>
  );
}

/** Code to paste on a website, with a Copy button. */
export function CodeBox({ label, hint, code }: { label: string; hint: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h4 className="text-sm font-medium">{label}</h4>
          <p className="text-sm text-gray-600">{hint}</p>
        </div>
        <button
          type="button"
          className="btn-secondary"
          aria-label={`Copy ${label}`}
          onClick={async () => {
            await navigator.clipboard.writeText(code).catch(() => undefined);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }}
        >
          {copied ? "Copied" : "Copy code"}
        </button>
      </div>
      <textarea readOnly rows={3} value={code} aria-label={label} className="input mt-2 font-mono text-xs" onFocus={(e) => e.target.select()} />
    </div>
  );
}
