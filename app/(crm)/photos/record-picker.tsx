"use client";

import { useState } from "react";

export type Choice = { value: string; label: string; sub: string };

/** A searchable list for phones: type part of a name or customer, tap one. Shows the pick with a "Change" link. */
export function RecordPicker({ label, choices, value, onChange, empty }: { label: string; choices: Choice[]; value: string; onChange: (v: string) => void; empty: string }) {
  const [q, setQ] = useState("");
  const picked = choices.find((c) => c.value === value);
  if (picked)
    return (
      <div className="flex items-center justify-between gap-2 border border-gray-300 bg-white px-3 py-2">
        <div className="min-w-0">
          <div className="text-xs text-gray-600">{label}</div>
          <div className="truncate font-medium">{picked.label}</div>
          {picked.sub && <div className="truncate text-sm text-gray-600">{picked.sub}</div>}
        </div>
        <button type="button" className="btn-secondary shrink-0 px-3 py-1 text-sm" onClick={() => onChange("")}>
          Change
        </button>
      </div>
    );
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = choices.filter((c) => words.every((w) => `${c.label} ${c.sub}`.toLowerCase().includes(w))).slice(0, 40);
  return (
    <div className="space-y-2">
      <label className="block">
        <span className="label">{label}</span>
        <input className="input" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or customer" aria-label={`Search ${label.toLowerCase()}`} />
      </label>
      {choices.length === 0 ? (
        <p className="text-sm text-gray-600">{empty}</p>
      ) : shown.length === 0 ? (
        <p className="text-sm text-gray-600">Nothing matches &ldquo;{q}&rdquo;.</p>
      ) : (
        <ul className="max-h-72 divide-y overflow-y-auto border border-gray-300 bg-white" aria-label={label}>
          {shown.map((c) => (
            <li key={c.value}>
              <button type="button" className="block w-full px-3 py-2 text-left hover:bg-gray-50" onClick={() => onChange(c.value)}>
                <span className="block truncate font-medium">{c.label}</span>
                {c.sub && <span className="block truncate text-sm text-gray-600">{c.sub}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
