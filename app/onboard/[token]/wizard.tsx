"use client";

import { useState } from "react";
import type { OnboardingState } from "@/lib/services/onboarding";
import { TAX_CLASSES, US_STATES, W9_CERTIFICATION, W9_CONSENT_NOTE } from "@/lib/w9";
import { SAFETY_ACK } from "@/lib/agreement";
import { shrinkImage } from "@/lib/client/shrink-image";

type Brand = { name: string; accent: string; phone: string };
type StepKey = "about" | "w9" | "id" | "agreement" | "payment" | "insurance" | "review";
const STEPS: { key: StepKey; label: string }[] = [
  { key: "about", label: "About you" },
  { key: "w9", label: "W-9" },
  { key: "id", label: "Photo ID" },
  { key: "agreement", label: "Agreement" },
  { key: "payment", label: "Get paid" },
  { key: "insurance", label: "Insurance" },
  { key: "review", label: "Send" },
];

function stepDone(s: OnboardingState, k: StepKey) {
  switch (k) {
    case "about": return !!s.worker.street;
    case "w9": return !!s.w9;
    case "id": return s.officeHasId;
    case "agreement": return s.companies.every((c) => c.signed);
    case "payment": return !!s.payment;
    case "insurance": return true; // optional
    case "review": return ["submitted", "approved"].includes(s.worker.status);
  }
}

export function Wizard({ token, initial, brand }: { token: string; initial: OnboardingState; brand: Brand }) {
  const [s, setS] = useState(initial);
  const firstOpen = STEPS.findIndex((x) => x.key !== "insurance" && !stepDone(initial, x.key));
  const [i, setI] = useState(firstOpen === -1 ? STEPS.length - 1 : firstOpen);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<{ message: string; field?: string } | null>(null);
  const step = STEPS[i].key;
  const status = s.worker.status;

  async function save(stepKey: string, data: unknown) {
    setBusy(true); setErr(null);
    try {
      const res = await fetch(`/api/onboard/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ step: stepKey, data }) });
      const json = await res.json();
      if (!res.ok) { setErr({ message: json.error ?? "Something went wrong", field: json.field }); return false; }
      setS(json); return true;
    } catch {
      setErr({ message: "No connection. Check your signal and try again." }); return false;
    } finally { setBusy(false); }
  }

  async function upload(kind: string, file: File, extra: Record<string, string> = {}) {
    setBusy(true); setErr(null);
    try {
      const fd = new FormData();
      fd.set("kind", kind);
      fd.set("file", await shrinkImage(file));
      for (const [k, v] of Object.entries(extra)) fd.set(k, v);
      const res = await fetch(`/api/onboard/${token}/upload`, { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) { setErr({ message: json.error ?? "Upload failed" }); return false; }
      setS(json); return true;
    } catch {
      setErr({ message: "Upload failed. Check your signal and try again." }); return false;
    } finally { setBusy(false); }
  }

  async function removeDoc(id: string) {
    setBusy(true); setErr(null);
    const res = await fetch(`/api/onboard/${token}/upload?id=${id}`, { method: "DELETE" });
    const json = await res.json();
    setBusy(false);
    if (!res.ok) setErr({ message: json.error ?? "Couldn't remove it" }); else setS(json);
  }

  const next = () => { setErr(null); setI((n) => Math.min(n + 1, STEPS.length - 1)); window.scrollTo({ top: 0 }); };
  const back = () => { setErr(null); setI((n) => Math.max(n - 1, 0)); window.scrollTo({ top: 0 }); };
  const ctx: StepProps = { s, save, upload, removeDoc, next, back, busy, err, setErr, brand };

  if (status === "submitted" && step === "review") return <Shell brand={brand}><Done brand={brand} title="Thanks, it's sent!" body="The office will look it over and text you if anything needs fixing. You can close this page." /></Shell>;

  return (
    <Shell brand={brand}>
      {status === "approved" ? (
        <ApprovedView ctx={ctx} />
      ) : (
        <>
          <p className="text-sm text-gray-500">Hi {s.worker.firstName}. About 10 minutes. Your progress saves as you go.</p>
          {status === "needs_changes" && s.worker.reviewNote && (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
              <div className="font-semibold">The office asked you to fix:</div>{s.worker.reviewNote}
            </div>
          )}
          <ol className="mt-4 flex gap-1" aria-label="Progress">
            {STEPS.map((x, n) => (
              <li key={x.key} className="flex-1">
                <button type="button" onClick={() => { setErr(null); setI(n); }} className="block w-full text-left" aria-current={n === i ? "step" : undefined}>
                  <span className="block h-1.5 rounded-full" style={{ background: n === i ? brand.accent : stepDone(s, x.key) && x.key !== "insurance" ? brand.accent + "80" : "#e7e5e4" }} />
                  <span className={`mt-1 hidden text-[11px] sm:block ${n === i ? "font-semibold text-gray-900" : "text-gray-500"}`}>{x.label}</span>
                </button>
              </li>
            ))}
          </ol>
          <p className="mt-3 text-xs font-medium uppercase tracking-wide text-gray-500">Step {i + 1} of {STEPS.length}</p>
          <div className="mt-1">
            {step === "about" && <About {...ctx} />}
            {step === "w9" && <W9 {...ctx} />}
            {step === "id" && <PhotoId {...ctx} />}
            {step === "agreement" && <Agreements {...ctx} />}
            {step === "payment" && <Payment {...ctx} />}
            {step === "insurance" && <Insurance {...ctx} />}
            {step === "review" && <Review {...ctx} goTo={(k) => setI(STEPS.findIndex((x) => x.key === k))} />}
          </div>
        </>
      )}
    </Shell>
  );
}

type StepProps = {
  s: OnboardingState;
  save: (step: string, data: unknown) => Promise<boolean>;
  upload: (kind: string, file: File, extra?: Record<string, string>) => Promise<boolean>;
  removeDoc: (id: string) => Promise<void>;
  next: () => void; back: () => void; busy: boolean;
  err: { message: string; field?: string } | null;
  setErr: (e: { message: string; field?: string } | null) => void;
  brand: Brand;
};

function Shell({ brand, children }: { brand: Brand; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-white">
      <header className="border-b border-gray-200" style={{ borderTop: `4px solid ${brand.accent}` }}>
        <div className="mx-auto max-w-lg px-5 py-3">
          <div className="text-sm font-semibold">{brand.name}</div>
          <div className="text-xs text-gray-500">Contractor paperwork</div>
        </div>
      </header>
      <main className="mx-auto max-w-lg px-5 pb-28 pt-4">{children}</main>
    </div>
  );
}

function Done({ brand, title, body }: { brand: Brand; title: string; body: string }) {
  return (
    <div className="py-16 text-center">
      <div className="mx-auto flex size-14 items-center justify-center rounded-full text-2xl text-white" style={{ background: brand.accent }}>✓</div>
      <h1 className="mt-4 text-xl font-semibold">{title}</h1>
      <p className="mt-2 text-gray-600">{body}</p>
      {brand.phone && <p className="mt-2 text-gray-600">Questions? Call {brand.phone}.</p>}
    </div>
  );
}

function H({ title, sub }: { title: string; sub?: string }) {
  return <div className="mb-4"><h1 className="text-xl font-semibold tracking-tight">{title}</h1>{sub && <p className="mt-1 text-sm text-gray-600">{sub}</p>}</div>;
}

function Err({ err }: { err: StepProps["err"] }) {
  if (!err) return null;
  return <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{err.message}</p>;
}

function Nav({ onBack, onNext, nextLabel = "Save & continue", busy, disabled }: { onBack?: () => void; onNext: () => void; nextLabel?: string; busy: boolean; disabled?: boolean }) {
  return (
    <div className="fixed inset-x-0 bottom-0 border-t border-gray-200 bg-white/95 backdrop-blur">
      <div className="mx-auto flex max-w-lg gap-2 px-5 py-3">
        {onBack && <button type="button" className="btn-secondary" onClick={onBack} disabled={busy}>Back</button>}
        <button type="button" className="btn-primary flex-1 py-3 text-base" onClick={onNext} disabled={busy || disabled}>{busy ? "Saving…" : nextLabel}</button>
      </div>
    </div>
  );
}

function Field({ label, name, err, hint, children }: { label: string; name?: string; err?: StepProps["err"]; hint?: string; children: React.ReactNode }) {
  const bad = name && err?.field === name;
  return (
    <div>
      <label className="block">
        <span className="label">{label}</span>
        <div className={bad ? "rounded-lg ring-2 ring-rose-400" : ""}>{children}</div>
      </label>
      {hint && <p className="mt-1 text-xs text-gray-500">{hint}</p>}
    </div>
  );
}

function useForm<T extends Record<string, unknown>>(init: T) {
  const [v, setV] = useState(init);
  const bind = (k: keyof T) => ({
    value: String(v[k] ?? ""),
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setV((o) => ({ ...o, [k]: e.target.value })),
  });
  return { v, setV, bind };
}

function StateSelect(props: { value: string; onChange: (e: React.ChangeEvent<HTMLSelectElement>) => void }) {
  return (
    <select className="input" {...props} autoComplete="address-level1">
      <option value="">State</option>
      {US_STATES.map((s) => <option key={s} value={s}>{s}</option>)}
    </select>
  );
}

/* ───────────── Steps ───────────── */

function About({ s, save, next, busy, err }: StepProps) {
  const w = s.worker;
  const { v, bind } = useForm({
    firstName: w.firstName, lastName: w.lastName, businessName: w.businessName, email: w.email,
    street: w.street, city: w.city, state: w.state || "OH", zip: w.zip,
    emergencyName: w.emergencyName, emergencyPhone: w.emergencyPhone,
  });
  return (
    <div className="space-y-4">
      <H title="About you" sub="Use your legal name, the one on your ID." />
      <div className="grid grid-cols-2 gap-3">
        <Field label="First name" name="firstName" err={err}><input className="input" autoComplete="given-name" {...bind("firstName")} /></Field>
        <Field label="Last name" name="lastName" err={err}><input className="input" autoComplete="family-name" {...bind("lastName")} /></Field>
      </div>
      <Field label="Business name (if you have one)" name="businessName" err={err}><input className="input" autoComplete="organization" {...bind("businessName")} /></Field>
      <Field label="Email (optional)" name="email" err={err}><input className="input" type="email" autoComplete="email" {...bind("email")} /></Field>
      <Field label="Home or mailing address" name="street" err={err}><input className="input" autoComplete="street-address" {...bind("street")} /></Field>
      <div className="grid grid-cols-[1fr_88px_100px] gap-2">
        <Field label="City" name="city" err={err}><input className="input" autoComplete="address-level2" {...bind("city")} /></Field>
        <Field label="State" name="state" err={err}><StateSelect {...bind("state")} /></Field>
        <Field label="ZIP" name="zip" err={err}><input className="input" inputMode="numeric" autoComplete="postal-code" {...bind("zip")} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Emergency contact" name="emergencyName" err={err}><input className="input" placeholder="Name" {...bind("emergencyName")} /></Field>
        <Field label="Their phone" name="emergencyPhone" err={err}><input className="input" type="tel" inputMode="tel" {...bind("emergencyPhone")} /></Field>
      </div>
      <Err err={err} />
      <Nav busy={busy} onNext={async () => { if (await save("about", v)) next(); }} />
    </div>
  );
}

function W9({ s, save, next, back, busy, err }: StepProps) {
  const w9 = s.w9;
  const w = s.worker;
  const { v, setV, bind } = useForm({
    legalName: String(w9?.legalName ?? `${w.firstName} ${w.lastName}`),
    businessName: String(w9?.businessName ?? w.businessName),
    taxClass: String(w9?.taxClass ?? "individual"),
    llcClass: String(w9?.llcClass ?? ""), otherClass: String(w9?.otherClass ?? ""),
    exemptPayeeCode: String(w9?.exemptPayeeCode ?? ""), fatcaCode: String(w9?.fatcaCode ?? ""),
    street: String(w9?.street ?? w.street), city: String(w9?.city ?? w.city), state: String(w9?.state ?? w.state), zip: String(w9?.zip ?? w.zip),
    tinType: String(w9?.tinType ?? "ssn"), tin: "",
    backupWithholding: Boolean(w9?.backupWithholding ?? false),
    certify: false, signatureName: "",
  });
  const [showTin, setShowTin] = useState(false);
  const [exempt, setExempt] = useState(!!(w9?.exemptPayeeCode || w9?.fatcaCode));
  const hasTin = !!w9?.tinLast4 && w9?.tinType === v.tinType;
  const isSsn = v.tinType === "ssn";

  return (
    <div className="space-y-4">
      <H title="Form W-9" sub="We need this to send you a 1099 at tax time. Your SSN is encrypted and only the office can see it." />
      <Field label="1. Name (as shown on your income tax return)" name="legalName" err={err}><input className="input" {...bind("legalName")} /></Field>
      <Field label="2. Business name / disregarded entity name (if different)" name="businessName" err={err}><input className="input" {...bind("businessName")} /></Field>
      <fieldset>
        <legend className="label">3. Federal tax classification</legend>
        <div className="space-y-1.5">
          {TAX_CLASSES.map((t) => (
            <label key={t.value} className={`flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 ${v.taxClass === t.value ? "border-gray-900 bg-gray-50" : "border-gray-200"}`}>
              <input type="radio" name="taxClass" className="size-4 shrink-0 accent-gray-900" checked={v.taxClass === t.value} onChange={() => setV((o) => ({ ...o, taxClass: t.value }))} />
              <span>
                <span className="block text-[15px]">{t.label}</span>
                {t.hint && <span className="block text-xs text-gray-500">{t.hint}</span>}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      {v.taxClass === "llc" && (
        <Field label="LLC is taxed as" name="llcClass" err={err} hint="Single-member LLC taxed as you personally? Pick Individual / sole proprietor above instead.">
          <select className="input" {...bind("llcClass")}><option value="">Pick one</option><option value="C">C corporation</option><option value="S">S corporation</option><option value="P">Partnership</option></select>
        </Field>
      )}
      {v.taxClass === "other" && <Field label="Describe" name="otherClass" err={err}><input className="input" {...bind("otherClass")} /></Field>}

      <button type="button" className="text-sm text-gray-600 underline" onClick={() => setExempt(!exempt)}>{exempt ? "Hide exemptions" : "4. Exemptions (most people skip this)"}</button>
      {exempt && (
        <div className="grid grid-cols-2 gap-3">
          <Field label="Exempt payee code" name="exemptPayeeCode" err={err}><input className="input" {...bind("exemptPayeeCode")} /></Field>
          <Field label="FATCA exemption code" name="fatcaCode" err={err}><input className="input" {...bind("fatcaCode")} /></Field>
        </div>
      )}

      <Field label="5–6. Address" name="street" err={err}><input className="input" {...bind("street")} /></Field>
      <div className="grid grid-cols-[1fr_88px_100px] gap-2">
        <input className="input" placeholder="City" aria-label="City" {...bind("city")} />
        <StateSelect {...bind("state")} />
        <input className="input" placeholder="ZIP" aria-label="ZIP" inputMode="numeric" {...bind("zip")} />
      </div>

      <fieldset>
        <legend className="label">Part I. Taxpayer identification number</legend>
        <div className="mb-2 grid grid-cols-2 gap-2">
          {(["ssn", "ein"] as const).map((t) => (
            <button key={t} type="button" onClick={() => setV((o) => ({ ...o, tinType: t, tin: "" }))}
              className={`rounded-lg border px-3 py-2 text-sm font-medium ${v.tinType === t ? "border-gray-900 bg-gray-900 text-white" : "border-gray-300"}`}>
              {t === "ssn" ? "Social Security # (or ITIN)" : "Business EIN"}
            </button>
          ))}
        </div>
        <div className={`relative ${err?.field === "tin" ? "rounded-lg ring-2 ring-rose-400" : ""}`}>
          <input aria-label={isSsn ? "Social Security number" : "EIN"} className="input pr-16 font-mono tracking-wider" inputMode="numeric" autoComplete="off"
            type={showTin ? "text" : "password"} placeholder={hasTin ? `On file, ending ${w9?.tinLast4} (type to replace)` : isSsn ? "123-45-6789" : "12-3456789"}
            {...bind("tin")} />
          <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 px-2 text-xs text-gray-500" onClick={() => setShowTin(!showTin)}>{showTin ? "Hide" : "Show"}</button>
        </div>
        {v.taxClass !== "individual" && isSsn && <p className="mt-1 text-xs text-gray-500">Business with an EIN? Switch to Business EIN.</p>}
      </fieldset>

      <fieldset className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-[13px] leading-relaxed text-gray-700">
        <legend className="px-1 text-sm font-semibold text-gray-900">Part II. Certification</legend>
        {W9_CERTIFICATION.map((line) => <p key={line} className="mt-1">{line}</p>)}
        <label className="mt-3 flex items-start gap-2">
          <input type="checkbox" className="mt-0.5 size-4 accent-gray-900" checked={v.backupWithholding} onChange={(e) => setV((o) => ({ ...o, backupWithholding: e.target.checked }))} />
          <span>Only check if the IRS has told you you&apos;re currently subject to backup withholding (this crosses out item 2).</span>
        </label>
        <p className="mt-2 text-xs text-gray-500">{W9_CONSENT_NOTE}</p>
      </fieldset>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-gray-900" checked={v.certify} onChange={(e) => setV((o) => ({ ...o, certify: e.target.checked }))} />
        <span>I certify the above under penalties of perjury, and I agree to sign electronically.</span>
      </label>
      <Field label="Signature: type your name exactly as on line 1" name="signatureName" err={err}>
        <input className="input font-serif text-lg italic" placeholder={v.legalName} {...bind("signatureName")} />
      </Field>
      {w9 && <p className="text-xs text-gray-500">Already signed on {new Date(String(w9.signedAt)).toLocaleDateString("en-US")}. Signing again replaces it.</p>}
      <Err err={err} />
      <Nav busy={busy} onBack={back} nextLabel={w9 && !v.certify ? "Keep it & continue" : "Sign & continue"}
        onNext={async () => { if (w9 && !v.certify && !v.tin) { next(); return; } if (await save("w9", v)) next(); }} />
    </div>
  );
}

function UploadBox({ label, hint, kind, s, upload, removeDoc, busy, extra, capture = true }: {
  label: string; hint?: string; kind: string; extra?: React.ReactNode | null; capture?: boolean;
} & Pick<StepProps, "s" | "upload" | "removeDoc" | "busy">) {
  const doc = s.docs.find((d) => d.kind === kind);
  return (
    <div className="rounded-xl border border-gray-200 p-4">
      <div className="flex items-center justify-between gap-2">
        <div><div className="font-medium">{label}</div>{hint && <div className="text-xs text-gray-500">{hint}</div>}</div>
        {doc && <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">Uploaded</span>}
      </div>
      {extra}
      {doc ? (
        <div className="mt-3 flex items-center justify-between gap-2 text-sm">
          <span className="truncate text-gray-600">{doc.filename}{doc.expiresOn ? ` · expires ${doc.expiresOn}` : ""}</span>
          <button type="button" className="shrink-0 text-rose-700 underline" disabled={busy} onClick={() => removeDoc(doc.id)}>Remove</button>
        </div>
      ) : (
        <label className={`mt-3 flex cursor-pointer items-center justify-center rounded-lg border-2 border-dashed border-gray-300 py-6 text-sm font-medium text-gray-700 ${busy ? "opacity-50" : "hover:border-gray-500"}`}>
          {busy ? "Uploading…" : "Take a photo or choose a file"}
          <input type="file" className="sr-only" accept="image/*,application/pdf" {...(capture ? { capture: "environment" as const } : {})} disabled={busy}
            onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) await upload(kind, f); }} />
        </label>
      )}
    </div>
  );
}

function PhotoId(p: StepProps) {
  const has = p.s.officeHasId;
  return (
    <div className="space-y-4">
      <H title="Photo ID" sub="Driver's license, state ID, or passport. Lay it flat, good light, all four corners showing." />
      <UploadBox label="Front of ID" kind="id_front" {...p} />
      <UploadBox label="Back of ID" hint="Optional" kind="id_back" {...p} />
      <Err err={p.err} />
      <Nav busy={p.busy} onBack={p.back} onNext={p.next} nextLabel="Continue" disabled={!has} />
    </div>
  );
}

function Agreements({ s, save, next, back, busy, err }: StepProps) {
  const todo = s.companies.find((c) => !c.signed);
  const [sig, setSig] = useState("");
  const [ack, setAck] = useState(false);
  const fullName = `${s.worker.firstName} ${s.worker.lastName}`;
  if (!todo) {
    return (
      <div className="space-y-3">
        <H title="Agreement" />
        {s.companies.map((c) => (
          <div key={c.id} className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
            <div className="font-semibold">{c.name}: signed</div>
            <div>by {c.signed!.name} on {new Date(c.signed!.at).toLocaleDateString("en-US")}</div>
          </div>
        ))}
        <Nav busy={busy} onBack={back} onNext={next} nextLabel="Continue" />
      </div>
    );
  }
  const n = s.companies.indexOf(todo) + 1;
  return (
    <div className="space-y-4">
      <H title={`${todo.name} agreement`} sub={s.companies.length > 1 ? `Agreement ${n} of ${s.companies.length}. You work with both companies, so you sign one for each.` : "Read it through, then sign at the bottom."} />
      <div className="max-h-[50vh] overflow-y-auto whitespace-pre-wrap rounded-lg border border-gray-200 bg-gray-50 p-4 text-[13px] leading-relaxed text-gray-800">{todo.text}</div>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-gray-900" checked={ack} onChange={(e) => setAck(e.target.checked)} />
        <span>{SAFETY_ACK}</span>
      </label>
      <Field label={`Sign: type your full name (${fullName})`} name="signatureName" err={err}>
        <input className="input font-serif text-lg italic" value={sig} onChange={(e) => setSig(e.target.value)} placeholder={fullName} />
      </Field>
      <p className="text-xs text-gray-500">Typing your name is your legal signature. We save the date, time and device it was signed on.</p>
      <Err err={err} />
      <Nav busy={busy} onBack={back} nextLabel="Sign agreement"
        onNext={async () => {
          const ok = await save("agreement", { companyId: todo.id, version: todo.version, safetyAck: ack, signatureName: sig });
          if (ok) { setSig(""); setAck(false); if (s.companies.filter((c) => !c.signed).length <= 1) next(); else window.scrollTo({ top: 0 }); }
        }} />
    </div>
  );
}

const METHODS = [
  { v: "zelle", l: "Zelle", d: "Fastest. Paid to your phone or email." },
  { v: "cashapp", l: "Cash App", d: "Paid to your $Cashtag." },
  { v: "direct_deposit", l: "Direct deposit", d: "Straight to your bank account." },
  { v: "check", l: "Check", d: "Mailed or picked up." },
  { v: "cash", l: "Cash", d: "Picked up in person." },
] as const;

function Payment({ s, save, next, back, busy, err }: StepProps) {
  const p = s.payment;
  const { v, setV, bind } = useForm({
    method: p?.method ?? "zelle", handle: p?.handle ?? "", mailAddress: p?.mailAddress ?? "",
    bankName: p?.bankName ?? "", accountType: p?.accountType ?? "", routing: "", account: "",
  });
  return (
    <div className="space-y-4">
      <H title="How do you want to be paid?" />
      <div className="space-y-1.5">
        {METHODS.map((m) => (
          <label key={m.v} className={`flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-3 ${v.method === m.v ? "border-gray-900 bg-gray-50" : "border-gray-200"}`}>
            <input type="radio" className="size-4 accent-gray-900" checked={v.method === m.v} onChange={() => setV((o) => ({ ...o, method: m.v }))} />
            <span><span className="block text-[15px] font-medium">{m.l}</span><span className="block text-xs text-gray-500">{m.d}</span></span>
          </label>
        ))}
      </div>
      {v.method === "zelle" && <Field label="Zelle phone number or email" name="handle" err={err}><input className="input" {...bind("handle")} placeholder={s.worker.phone} /></Field>}
      {v.method === "cashapp" && <Field label="$Cashtag" name="handle" err={err}><input className="input" {...bind("handle")} placeholder="$yourname" /></Field>}
      {v.method === "check" && <Field label="Mail checks to" name="mailAddress" err={err} hint="Or type “pick up” to get it at the office."><textarea className="input" rows={2} {...bind("mailAddress")} /></Field>}
      {v.method === "direct_deposit" && (
        <div className="space-y-3">
          {p?.accountLast4 && <p className="text-sm text-gray-600">Account ending {p.accountLast4} is on file. Leave the numbers blank to keep it.</p>}
          <Field label="Bank name" name="bankName" err={err}><input className="input" {...bind("bankName")} /></Field>
          <Field label="Account type" name="accountType" err={err}>
            <select className="input" {...bind("accountType")}><option value="">Pick one</option><option value="checking">Checking</option><option value="savings">Savings</option></select>
          </Field>
          <Field label="Routing number" name="routing" err={err} hint="9 digits, bottom-left of a check"><input className="input font-mono" inputMode="numeric" autoComplete="off" {...bind("routing")} /></Field>
          <Field label="Account number" name="account" err={err}><input className="input font-mono" inputMode="numeric" autoComplete="off" {...bind("account")} /></Field>
        </div>
      )}
      <Err err={err} />
      <Nav busy={busy} onBack={back} onNext={async () => { if (await save("payment", v)) next(); }} />
    </div>
  );
}

function ExpiryUpload({ title, hint, kind, fields, p }: {
  title: string; hint?: string; kind: string; fields: { name: string; label: string }[]; p: StepProps;
}) {
  const doc = p.s.docs.find((d) => d.kind === kind);
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [file, setFile] = useState<File | null>(null);
  if (doc && !open) {
    return (
      <div className="rounded-xl border border-gray-200 p-4">
        <div className="flex items-center justify-between"><div className="font-medium">{title}</div><span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">On file</span></div>
        <div className="mt-2 flex items-center justify-between text-sm text-gray-600">
          <span className="truncate">{doc.expiresOn ? `Expires ${doc.expiresOn}` : doc.filename}</span>
          <button type="button" className="text-rose-700 underline" disabled={p.busy} onClick={() => setOpen(true)}>Replace</button>
        </div>
      </div>
    );
  }
  return (
    <div className="rounded-xl border border-gray-200 p-4">
      <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen(!open)}>
        <span><span className="block font-medium">{title}</span>{hint && <span className="block text-xs text-gray-500">{hint}</span>}</span>
        <span className="text-sm text-gray-500">{open ? "Close" : "Add"}</span>
      </button>
      {open && (
        <div className="mt-3 space-y-3">
          {fields.map((f) => (
            <label key={f.name} className="block"><span className="label">{f.label}</span>
              <input className="input" type={f.name === "expiresOn" ? "date" : "text"} value={vals[f.name] ?? ""} onChange={(e) => setVals((o) => ({ ...o, [f.name]: e.target.value }))} /></label>
          ))}
          <input type="file" accept="image/*,application/pdf" className="block w-full text-sm" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          <button type="button" className="btn-primary w-full" disabled={!file || p.busy}
            onClick={async () => { if (file && await p.upload(kind, file, vals)) { setOpen(false); setFile(null); setVals({}); } }}>
            {p.busy ? "Uploading…" : "Upload"}
          </button>
        </div>
      )}
    </div>
  );
}

function Insurance(p: StepProps & { hideNav?: boolean }) {
  return (
    <div className="space-y-4">
      <H title="Insurance & license" sub="Optional. If you have any of these, add them now. Otherwise skip." />
      <ExpiryUpload p={p} kind="coi" title="General liability insurance (COI)" hint="Certificate of insurance"
        fields={[{ name: "carrier", label: "Insurance company" }, { name: "policyNumber", label: "Policy #" }, { name: "expiresOn", label: "Expires" }]} />
      <ExpiryUpload p={p} kind="wc_cert" title="Workers' comp certificate" hint="Ohio BWC certificate"
        fields={[{ name: "policyNumber", label: "Policy #" }, { name: "expiresOn", label: "Expires" }]} />
      <ExpiryUpload p={p} kind="wc_exemption" title="Workers' comp exemption" hint="If you're exempt"
        fields={[{ name: "note", label: "Note (optional)" }, { name: "expiresOn", label: "Expires (if it has one)" }]} />
      <ExpiryUpload p={p} kind="license" title="Trade license" hint="Electrical, plumbing, HVAC, etc."
        fields={[{ name: "licenseNumber", label: "License #" }, { name: "licenseState", label: "State" }, { name: "expiresOn", label: "Expires" }]} />
      <Err err={p.err} />
      {!p.hideNav && <Nav busy={p.busy} onBack={p.back} onNext={p.next} nextLabel={p.s.docs.some((d) => ["coi", "wc_cert", "wc_exemption", "license"].includes(d.kind)) ? "Continue" : "Skip for now"} />}
    </div>
  );
}

function Review({ s, save, back, busy, err, goTo }: StepProps & { goTo: (k: StepKey) => void }) {
  const items: { k: StepKey; label: string; done: boolean; optional?: boolean }[] = [
    { k: "about", label: "Your info", done: stepDone(s, "about") },
    { k: "w9", label: "W-9 signed", done: stepDone(s, "w9") },
    { k: "id", label: "Photo ID", done: stepDone(s, "id") },
    { k: "agreement", label: s.companies.length > 1 ? "Agreements signed" : "Agreement signed", done: stepDone(s, "agreement") },
    { k: "payment", label: "How you get paid", done: stepDone(s, "payment") },
    { k: "insurance", label: "Insurance & license", done: s.docs.some((d) => ["coi", "wc_cert", "wc_exemption", "license"].includes(d.kind)), optional: true },
  ];
  const ready = items.every((x) => x.done || x.optional);
  return (
    <div className="space-y-4">
      <H title="Check & send" sub="Tap anything to change it." />
      <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200">
        {items.map((x) => (
          <li key={x.k}>
            <button type="button" onClick={() => goTo(x.k)} className="flex w-full items-center justify-between px-4 py-3 text-left">
              <span>{x.label}</span>
              <span className={`text-sm ${x.done ? "text-emerald-700" : x.optional ? "text-gray-400" : "font-medium text-rose-700"}`}>
                {x.done ? "✓ Done" : x.optional ? "Skipped" : "Missing"}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <Err err={err} />
      <Nav busy={busy} onBack={back} disabled={!ready} nextLabel="Send to the office" onNext={() => save("submit", {})} />
    </div>
  );
}

function ApprovedView({ ctx }: { ctx: StepProps }) {
  return (
    <div className="space-y-4">
      <Done brand={ctx.brand} title="You're all set" body="Your paperwork is approved. If your insurance or license renews, upload the new one here." />
      <Insurance {...ctx} hideNav />
    </div>
  );
}
