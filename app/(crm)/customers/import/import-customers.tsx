"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { formatPhone } from "@/lib/phone";
import type { ImportSummary } from "@/lib/services/customer-import";
import { importCustomersAction, previewImportAction } from "../../customer-actions";

const people = (n: number) => `${n.toLocaleString("en-US")} ${n === 1 ? "customer" : "customers"}`;

/** Excel on Windows often saves CSV in the older Windows encoding; read that too, so accents survive. */
async function readText(file: File) {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

export function ImportCustomers() {
  const [text, setText] = useState("");
  const [found, setFound] = useState<ImportSummary>();
  const [done, setDone] = useState<ImportSummary>();
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function pick(file: File | undefined) {
    setFound(undefined);
    setDone(undefined);
    setError("");
    if (!file) return;
    if (/\.(xlsx?|numbers)$/i.test(file.name)) return setError("That's a spreadsheet file. Open it, save it as CSV, and pick that file.");
    if (file.size > 3_000_000) return setError("That file is too large. Split it into smaller files.");
    start(async () => {
      const t = await readText(file);
      setText(t);
      const r = await previewImportAction(t);
      if ("error" in r) setError(r.error);
      else setFound(r);
    });
  }
  const save = () =>
    start(async () => {
      const r = await importCustomersAction(text);
      if ("error" in r) return setError(r.error);
      setFound(undefined);
      setDone(r);
    });

  return (
    <div className="card space-y-4 p-4">
      <label className="block">
        <span className="label">CSV file</span>
        <input type="file" accept=".csv,text/csv" disabled={pending} onChange={(e) => pick(e.target.files?.[0])} className="input" />
      </label>
      <div aria-live="polite" className="space-y-4 text-sm">
        {pending && <p className="text-gray-600">{found ? "Adding customers…" : "Reading the file…"}</p>}
        {error && <p className="text-rose-700">{error}</p>}
        {done && (
          <p>
            {people(done.add)} added.{" "}
            <Link href="/customers" className="text-brand underline">
              See customers
            </Link>
          </p>
        )}
        {found && !pending && (
          <>
            <p className="font-medium">{found.add ? `${people(found.add)} to add, with ${found.addresses.toLocaleString("en-US")} ${found.addresses === 1 ? "address" : "addresses"}.` : "Nobody new in this file."}</p>
            {found.sample.length > 0 && (
              <div>
                <h2 className="font-medium">How the first ones will look</h2>
                <ul className="mt-1 divide-y">
                  {found.sample.map((c, i) => (
                    <li key={i} className="py-2">
                      <span className="font-medium">{c.name}</span>
                      <span className="block text-gray-600">{[formatPhone(c.phone), c.email, c.address].filter(Boolean).join(" · ") || "No phone, email or address found"}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            <More title={`${people(found.existing.length)} already here, left as they are`} items={found.existing} />
            <More title={`${found.problems.length} ${found.problems.length === 1 ? "row" : "rows"} to know about`} items={found.problems} />
            {found.addresses > 0 && <p className="text-gray-600">Addresses without a city or state are saved as Cincinnati, OH.</p>}
            {found.add > 0 && (
              <button type="button" className="btn-primary" onClick={save}>
                Add {people(found.add)}
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function More({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <details>
      <summary className="cursor-pointer">{title}</summary>
      <ul className="mt-1 max-h-64 list-disc overflow-y-auto pl-6 text-gray-600">
        {items.map((t, i) => (
          <li key={i}>{t}</li>
        ))}
      </ul>
    </details>
  );
}
