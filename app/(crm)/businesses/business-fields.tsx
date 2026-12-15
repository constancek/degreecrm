"use client";

import { useState } from "react";
import { INDUSTRIES } from "@/lib/business-industries";

export type BusinessValues = {
  legalName: string;
  dba: string;
  showDba: boolean;
  industry: string;
  email: string;
  phone: string;
  street: string;
  unit: string;
  city: string;
  state: string;
  zip: string;
  billingSame: boolean;
  billStreet: string;
  billUnit: string;
  billCity: string;
  billState: string;
  billZip: string;
  notes: string;
};

function Input({ label, name, value, ...rest }: { label: string; name: string; value?: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label>
      <span className="label">{label}</span>
      <input name={name} className="input" defaultValue={value} {...rest} />
    </label>
  );
}

/** New Business / Edit business: details, address, primary contact (new form only), billing address. */
export function BusinessFields({ b, contacts }: { b?: BusinessValues; contacts?: { id: string; name: string }[] }) {
  const [mode, setMode] = useState<"none" | "existing" | "new">("none");
  const [same, setSame] = useState(b?.billingSame ?? true);
  return (
    <div className="space-y-5">
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">Business details</legend>
        <Input label="Legal name" name="legalName" value={b?.legalName} required maxLength={200} />
        <Input label="DBA (doing business as)" name="dba" value={b?.dba} maxLength={200} />
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="showDba" defaultChecked={b?.showDba ?? false} className="mt-1" />
          <span>
            Display DBA on customer-facing documents
            <span className="block text-xs text-gray-500">When off, the legal name is used on proposals and invoices instead.</span>
          </span>
        </label>
        <div className="grid gap-3 sm:col-span-2 sm:grid-cols-3">
        <label>
          <span className="label">Industry</span>
          <select name="industry" className="input" defaultValue={b?.industry ?? ""}>
            <option value="">Select an industry…</option>
            {INDUSTRIES.map((i) => (
              <option key={i}>{i}</option>
            ))}
          </select>
        </label>
        <Input label="Business email" name="email" type="email" value={b?.email} maxLength={200} />
        <Input label="Business phone" name="phone" type="tel" value={b?.phone} maxLength={40} />
        </div>
      </fieldset>
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">Address</legend>
        <Input label="Street" name="street" value={b?.street} maxLength={200} />
        <Input label="Address line 2" name="unit" value={b?.unit} maxLength={50} placeholder="Suite, unit, floor (optional)" />
        <Input label="City" name="city" value={b?.city} maxLength={100} />
        <div className="grid grid-cols-2 gap-2">
          <Input label="State" name="state" value={b?.state ?? "OH"} maxLength={2} />
          <Input label="ZIP" name="zip" value={b?.zip} maxLength={10} inputMode="numeric" />
        </div>
      </fieldset>
      {contacts && (
        <fieldset className="space-y-3">
          <legend className="mb-2 font-semibold">Primary contact</legend>
          <input type="hidden" name="contactMode" value={mode} />
          <div role="radiogroup" aria-label="Primary contact" className="flex flex-wrap gap-2">
            {(
              [
                ["none", "None yet"],
                ["existing", "Existing contact"],
                ["new", "New contact"],
              ] as const
            ).map(([k, label]) => (
              <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)} className={mode === k ? "btn-primary" : "btn-secondary"}>
                {label}
              </button>
            ))}
          </div>
          {mode === "existing" && (
            <label className="block">
              <span className="label">Contact</span>
              <select name="contactId" className="input" required defaultValue="">
                <option value="" disabled>
                  Pick a contact…
                </option>
                {contacts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {mode === "new" && (
            <div className="grid gap-3 sm:grid-cols-3">
              <Input label="Contact name" name="contactName" required maxLength={200} />
              <Input label="Contact email" name="contactEmail" type="email" maxLength={200} />
              <Input label="Contact phone" name="contactPhone" type="tel" maxLength={40} />
            </div>
          )}
        </fieldset>
      )}
      <fieldset className="grid gap-3 sm:grid-cols-2">
        <legend className="mb-2 font-semibold">Billing address</legend>
        <label className="flex items-start gap-2 text-sm sm:col-span-2">
          <input type="checkbox" name="billingSame" checked={same} onChange={(e) => setSame(e.target.checked)} className="mt-1" />
          <span>
            Same as address
            <span className="block text-xs text-gray-500">Turn off to enter a separate billing address.</span>
          </span>
        </label>
        {!same && (
          <>
            <Input label="Billing street" name="billStreet" value={b?.billStreet} required maxLength={200} />
            <Input label="Billing address line 2" name="billUnit" value={b?.billUnit} maxLength={50} />
            <Input label="Billing city" name="billCity" value={b?.billCity} maxLength={100} />
            <div className="grid grid-cols-2 gap-2">
              <Input label="Billing state" name="billState" value={b?.billState || "OH"} maxLength={2} />
              <Input label="Billing ZIP" name="billZip" value={b?.billZip} maxLength={10} inputMode="numeric" />
            </div>
          </>
        )}
      </fieldset>
      <label className="block">
        <span className="label">Notes (office only)</span>
        <textarea name="notes" rows={2} maxLength={5000} className="input" defaultValue={b?.notes} />
      </label>
    </div>
  );
}
