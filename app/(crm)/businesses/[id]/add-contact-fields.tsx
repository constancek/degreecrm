"use client";

import { useState } from "react";

/** Add contact: an existing customer, or a new one made here. */
export function AddContactFields({ people }: { people: { id: string; name: string }[] }) {
  const [mode, setMode] = useState<"existing" | "new">(people.length ? "existing" : "new");
  return (
    <div className="space-y-3">
      <input type="hidden" name="mode" value={mode} />
      <div role="radiogroup" aria-label="Which contact" className="flex gap-2">
        {(
          [
            ["existing", "Existing contact"],
            ["new", "New contact"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} type="button" role="radio" aria-checked={mode === k} onClick={() => setMode(k)} className={mode === k ? "btn-primary" : "btn-secondary"}>
            {label}
          </button>
        ))}
      </div>
      {mode === "existing" ? (
        <label className="block">
          <span className="label">Contact</span>
          <select name="contactId" className="input" required defaultValue="">
            <option value="" disabled>
              Pick a contact…
            </option>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            <span className="label">Contact name</span>
            <input name="contactName" className="input" required maxLength={200} />
          </label>
          <label>
            <span className="label">Contact email</span>
            <input name="contactEmail" type="email" className="input" maxLength={200} />
          </label>
          <label>
            <span className="label">Contact phone</span>
            <input name="contactPhone" type="tel" className="input" maxLength={40} />
          </label>
        </div>
      )}
    </div>
  );
}
