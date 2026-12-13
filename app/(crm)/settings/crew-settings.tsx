"use client";

import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { saveCrewSettingsAction } from "../crew/actions";

type Props = { companyId: string; name: string; legalName: string; phone: string; textFrom: string; agreementText: string; version: number; usesMainNumber: boolean };

/** Crew paperwork for one company: name on the agreement, texting number, agreement wording. */
export function CrewSettings({ companyId, name, legalName, phone, textFrom, agreementText, version, usesMainNumber }: Props) {
  const { state, pending, onSubmit } = useKeepForm(saveCrewSettingsAction.bind(null, companyId));
  return (
    <section className="card p-4">
      <details>
        <summary className="cursor-pointer font-semibold">{name}: crew paperwork</summary>
        <form onSubmit={onSubmit} className="mt-3 space-y-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label>
              <span className="label">Legal name</span>
              <input name="legalName" className="input" defaultValue={legalName} placeholder={name} />
            </label>
            <label>
              <span className="label">Office phone</span>
              <input name="phone" type="tel" className="input" defaultValue={phone} />
            </label>
            <label>
              <span className="label">Quo number to text from</span>
              <input name="textFrom" type="tel" className="input" defaultValue={textFrom} placeholder={usesMainNumber ? "Main number" : ""} />
            </label>
          </div>
          {!usesMainNumber && !textFrom && <p className="text-sm text-gray-600">Without a number, the app gives you each person&apos;s link to send yourself.</p>}
          <label className="block">
            <span className="label">Contractor agreement (version {version})</span>
            <textarea name="agreementText" rows={14} className="input font-mono text-xs" defaultValue={agreementText} />
          </label>
          <p className="text-xs text-gray-500">
            {"{{company}}, {{contractor}}, {{business}} and {{date}} fill in by themselves. Changing the wording makes a new version; copies already signed stay as they were. This is starter wording: have an attorney read it."}
          </p>
          <ErrorText text={state?.error} />
          {state?.ok && (
            <p role="status" className="text-sm text-emerald-700">
              {state.ok}
            </p>
          )}
          <button className="btn-primary" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </button>
        </form>
      </details>
    </section>
  );
}
