"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { MAX_PHOTOS, MAX_PHOTO_BYTES, TIMES_OF_DAY, daysText, isOpenDay, type BookingQuestion } from "@/lib/booking-form";
import { shrinkImage } from "@/lib/client/shrink-image";
import { submitRequestAction } from "./actions";

type Photo = { id: string; photo: File; thumb: File; url: string };

const Star = () => (
  <span aria-hidden className="text-red-700">
    {" "}
    *
  </span>
);
const Optional = () => <span className="font-normal text-gray-600"> (optional)</span>;

function Text({ label, name, optional, wide, ...rest }: { label: string; name: string; optional?: boolean; wide?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={wide ? "sm:col-span-2" : undefined}>
      <span className="label">
        {label}
        {optional ? <Optional /> : <Star />}
      </span>
      <input name={name} required={!optional} className="input py-3 text-base" {...rest} />
    </label>
  );
}

function Section({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <fieldset className="border-0 p-0">
      <legend className="mb-3 flex items-center gap-2 text-lg font-semibold">
        <span aria-hidden className="inline-flex size-7 items-center justify-center bg-brand text-sm text-paper">
          {n}
        </span>
        {title}
      </legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

/** Shrinks one picked photo (and a small copy for lists); null when the browser can't read it. */
async function prepare(file: File): Promise<Photo | null> {
  const photo = await shrinkImage(file, 1400, 0.72);
  const thumb = await shrinkImage(file, 400, 0.7);
  if (!/^image\/(jpeg|png|webp)$/.test(photo.type) || thumb.size > 400 * 1024) return null;
  return { id: crypto.randomUUID(), photo, thumb, url: URL.createObjectURL(thumb) };
}

export function RequestForm({
  slug,
  company,
  questions,
  sources,
  showDetails,
  showDates,
  days,
  minDate,
  maxDate,
  photos: photoField,
  prefill,
}: {
  slug: string;
  company: string;
  questions: BookingQuestion[];
  sources: string[];
  showDetails: boolean;
  showDates: boolean;
  days: number[];
  minDate: string;
  maxDate: string;
  photos: { label: string; required: boolean } | null;
  /** The portal fills in what we already know about the customer. */
  prefill?: Partial<Record<"firstName" | "lastName" | "email" | "phone" | "street" | "unit" | "city" | "state" | "zip", string>>;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [reading, setReading] = useState(false);
  // One id per filled-in form, so a double tap or a retry never makes two requests.
  const clientId = useRef("");
  const thanks = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (done) thanks.current?.focus();
  }, [done]);

  async function addPhotos(files: FileList | File[]) {
    const picked = [...files];
    if (!picked.length) return;
    setError(null);
    setReading(true);
    const room = MAX_PHOTOS - photos.length;
    const made = await Promise.all(picked.slice(0, room).map(prepare));
    setReading(false);
    const next = [...photos, ...made.filter((p) => p !== null)];
    if (next.reduce((s, p) => s + p.photo.size + p.thumb.size, 0) > MAX_PHOTO_BYTES) return setError("Those photos are too large together. Add fewer.");
    setPhotos(next);
    if (made.includes(null)) setError("One of the files couldn't be read. Use JPEG or PNG photos.");
    else if (picked.length > room) setError(`Up to ${MAX_PHOTOS} photos. The rest weren't added.`);
  }

  function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    if (showDates && !fd.getAll("times").length) return setError("Pick the time of day that works best.");
    if (photoField?.required && !photos.length) return setError("Please add at least one photo.");
    clientId.current ||= crypto.randomUUID();
    fd.set("clientId", clientId.current);
    photos.forEach((p, n) => {
      fd.set(`photo${n}`, p.photo);
      fd.set(`thumb${n}`, p.thumb);
    });
    setError(null);
    start(async () => {
      const res = await submitRequestAction(slug, fd).catch(() => ({ error: "We couldn't reach the server. Check your connection and try again.", thankYouUrl: undefined }));
      if (res.error) return setError(res.error);
      if (res.thankYouUrl) window.location.assign(res.thankYouUrl);
      else setDone(true);
    });
  }

  if (done)
    return (
      <div className="px-5 py-12 text-center sm:px-8">
        <h2 ref={thanks} tabIndex={-1} className="text-2xl font-semibold outline-none">
          Request received
        </h2>
        <p className="mt-2 text-gray-600">Thank you! {company} will contact you to confirm the appointment.</p>
      </div>
    );

  // Only the days the company books; the server checks the same.
  const checkDay = (e: React.ChangeEvent<HTMLInputElement>) => e.target.setCustomValidity(e.target.value && !isOpenDay(e.target.value, days) ? `We book appointments on ${daysText(days)}. Pick another day.` : "");
  let n = 0;
  return (
    <form onSubmit={submit} aria-label="Appointment request" className="space-y-8 px-5 py-7 sm:px-8">
      <Section n={++n} title="Contact Information">
        <Text label="First Name" name="firstName" defaultValue={prefill?.firstName} autoComplete="given-name" maxLength={100} />
        <Text label="Last Name" name="lastName" defaultValue={prefill?.lastName} autoComplete="family-name" maxLength={100} />
        <Text label="Email Address" name="email" defaultValue={prefill?.email} type="email" autoComplete="email" />
        <Text label="Phone Number" name="phone" defaultValue={prefill?.phone} type="tel" autoComplete="tel" />
      </Section>

      <Section n={++n} title="Project Address">
        <Text label="Address" name="street" defaultValue={prefill?.street} autoComplete="address-line1" maxLength={200} wide />
        <Text label="Address Line 2" name="unit" defaultValue={prefill?.unit} autoComplete="address-line2" maxLength={60} optional wide />
        <Text label="City" name="city" defaultValue={prefill?.city} autoComplete="address-level2" maxLength={100} wide />
        <Text label="State" name="state" autoComplete="address-level1" maxLength={2} pattern="[A-Za-z]{2}" title="Two letters, like OH" defaultValue={prefill?.state || "OH"} />
        <Text label="Postal Code" name="zip" defaultValue={prefill?.zip} autoComplete="postal-code" inputMode="numeric" pattern="\d{5}(-\d{4})?" title="5-digit ZIP code" />
      </Section>

      {showDetails && (
        <Section n={++n} title="Service Details">
          <label className="sm:col-span-2">
            <span className="label">
              Tell us about your project
              <Star />
            </span>
            <textarea name="details" required minLength={10} maxLength={5000} rows={4} placeholder="Enter as many details as you can" className="input py-3 text-base" />
          </label>
        </Section>
      )}

      {(showDates || sources.length > 0 || questions.length > 0) && (
        <Section n={++n} title={showDates ? "Scheduling Preferences" : "A Few Questions"}>
          {sources.length > 0 && (
            <label className="sm:col-span-2">
              <span className="label">
                How did you hear about us?
                <Star />
              </span>
              <select name="source" required defaultValue="" className="input py-3 text-base">
                <option value="" disabled>
                  Select…
                </option>
                {sources.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
          {showDates && (
            <>
              <Text label="Preferred Date" name="preferredDate" type="date" min={minDate} max={maxDate} onChange={checkDay} />
              <Text label="Alternate Date" name="alternateDate" type="date" min={minDate} max={maxDate} onChange={checkDay} optional />
              {days.length < 7 && <p className="-mt-2 text-sm text-gray-600 sm:col-span-2">We book appointments on {daysText(days)}.</p>}
              <fieldset className="sm:col-span-2">
                <legend className="label">
                  What time of day works best?
                  <Star />
                </legend>
                <div className="flex flex-wrap gap-2">
                  {Object.entries(TIMES_OF_DAY).map(([k, label]) => (
                    <label key={k} className="flex min-h-11 cursor-pointer items-center gap-2 border border-ink px-4 py-2 text-sm font-medium has-[:checked]:bg-brand has-[:checked]:text-paper has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
                      <input type="checkbox" name="times" value={k} className="size-4" />
                      {label}
                    </label>
                  ))}
                </div>
              </fieldset>
            </>
          )}
          {questions.map((q) => (
            <Question key={q.id} q={q} />
          ))}
        </Section>
      )}

      {photoField && (
        <Section n={++n} title={photoField.required ? "Project Photos" : "Project Photos (Optional)"}>
          <div className="sm:col-span-2">
            <label
              className="block cursor-pointer border-2 border-dashed border-rule p-6 text-center hover:bg-paper-2 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                void addPhotos(e.dataTransfer.files);
              }}
            >
              <span className="block font-medium">{photoField.label}</span>
              <span className="mt-1 block text-sm text-gray-600">{reading ? "Getting your photos ready…" : `Tap to choose, or drop them here. Up to ${MAX_PHOTOS}.`}</span>
              <input
                type="file"
                accept="image/*"
                multiple
                className="sr-only"
                disabled={reading || photos.length >= MAX_PHOTOS}
                onChange={(e) => {
                  const files = [...(e.target.files ?? [])];
                  e.target.value = "";
                  void addPhotos(files);
                }}
              />
            </label>
            {photos.length > 0 && (
              <ul aria-label="Photos added" className="mt-3 flex flex-wrap gap-3">
                {photos.map((p, i) => (
                  <li key={p.id} className="text-center">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={`Photo ${i + 1}`} className="size-24 border border-rule object-cover" />
                    <button type="button" className="mt-1 min-h-8 px-2 text-sm underline" aria-label={`Remove photo ${i + 1}`} onClick={() => setPhotos(photos.filter((x) => x.id !== p.id))}>
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Section>
      )}

      {/* Honeypot: hidden from people, bots fill it in. */}
      <input name="company_website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-0 w-0" />

      <div className="space-y-4 text-sm">
        <label className="flex items-start gap-3">
          <input type="checkbox" name="smsConsent" className="mt-0.5 size-5 shrink-0" />
          <span>
            I agree to receive text messages from {company}. These may include project updates and appointment reminders. Message and data rates may apply. Message frequency varies. Reply HELP for help or STOP to opt out. <PolicyLinks slug={slug} />
          </span>
        </label>
        <label className="flex items-start gap-3">
          <input type="checkbox" name="accepted" required className="mt-0.5 size-5 shrink-0" />
          <span>
            I accept the <PolicyLinks slug={slug} />
            <Star />
          </span>
        </label>
      </div>

      <div>
        {error && (
          <p role="alert" className="mb-3 border border-red-300 bg-red-50 p-3 text-sm text-red-800">
            {error}
          </p>
        )}
        <button className="btn-primary w-full py-3 text-base" disabled={pending || reading}>
          {pending ? "Sending…" : "Submit Request"}
        </button>
      </div>
    </form>
  );
}

const PolicyLinks = ({ slug }: { slug: string }) => (
  <>
    <a href={`/book/${slug}/terms`} target="_blank" className="underline">
      Terms and Conditions
    </a>{" "}
    and{" "}
    <a href={`/book/${slug}/privacy`} target="_blank" className="underline">
      Privacy Policy
    </a>
  </>
);

function Question({ q }: { q: BookingQuestion }) {
  const mark = q.required ? <Star /> : <Optional />;
  const name = `q:${q.id}`;
  const [any, setAny] = useState(0);
  if (q.type === "checkboxes")
    return (
      <fieldset className="sm:col-span-2">
        <legend className="label">
          {q.prompt}
          {mark}
        </legend>
        <div className="space-y-2">
          {q.choices.map((c) => (
            <label key={c} className="flex items-center gap-2 text-sm">
              {/* Required means at least one box: the browser asks until one is ticked. */}
              <input type="checkbox" name={name} value={c} required={q.required && any === 0} onChange={(e) => setAny((k) => k + (e.target.checked ? 1 : -1))} className="size-5" />
              {c}
            </label>
          ))}
        </div>
      </fieldset>
    );
  return (
    <label className="sm:col-span-2">
      <span className="label">
        {q.prompt}
        {mark}
      </span>
      {q.type === "dropdown" ? (
        <select name={name} required={q.required} defaultValue="" className="input py-3 text-base">
          <option value="">Select…</option>
          {q.choices.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      ) : (
        <input name={name} required={q.required} maxLength={1000} className="input py-3 text-base" />
      )}
    </label>
  );
}
