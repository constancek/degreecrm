"use client";

import { useState, useTransition } from "react";
import { refreshJobCostsAction } from "@/app/(crm)/work-actions";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import type { JobCosts } from "@/lib/services/work";

export const COST_TYPE_LABEL: Record<string, string> = { materials: "Materials", labor: "Labor", subs: "Subcontractors", equipment: "Equipment", other: "Other" };

/** "Get costs from Kathy now": sends the job to Kathy if it changed and reads its costs back. */
export function KathyRefresh({ jobId }: { jobId: string }) {
  const [pending, start] = useTransition();
  const [said, setSaid] = useState<{ error?: string; ok?: string }>({});
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={pending} onClick={() => start(async () => setSaid(await refreshJobCostsAction(jobId)))}>
        {pending ? "Asking Kathy…" : "Get costs from Kathy now"}
      </button>
      {(said.ok || said.error) && (
        <span role="status" className={`text-xs ${said.error ? "text-red-700" : "text-gray-600"}`}>
          {said.error ?? said.ok}
        </span>
      )}
    </span>
  );
}

/** What Admin Kathy has spent on this job: read-only here; it changes when Kathy's does. */
export function BooksCostCard({ jobId, costs, kathyJobUrl }: { jobId: string; costs: JobCosts; kathyJobUrl: string | null }) {
  return (
    <section aria-label="Costs from Kathy" className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Costs from Kathy</h2>
        <KathyRefresh jobId={jobId} />
      </div>
      <p className="mt-1 text-sm text-gray-600">
        Bills, card and bank transactions and payroll hours put on this job in Admin Kathy. Enter and change them there; they come over each night.
        {costs.booksCostsAt ? ` Last read ${new Date(costs.booksCostsAt).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" })}.` : " Not read yet."}
        {kathyJobUrl && (
          <>
            {" "}
            <a className="underline" href={kathyJobUrl} target="_blank" rel="noreferrer">
              Open this job in Kathy
            </a>
          </>
        )}
      </p>
      {costs.books.length === 0 ? (
        <p className="mt-2 text-sm text-gray-600">No costs on this job in Kathy yet.</p>
      ) : (
        <ul className="mt-2 divide-y text-sm">
          {costs.books.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="w-16 text-gray-600">{formatYmd(c.date)}</span>
              <span className="min-w-0 flex-1">
                {c.what}
                <span className="block text-xs text-gray-500">{[c.type ? COST_TYPE_LABEL[c.type] : "Type not set", c.account, c.code].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="ml-auto tabular-nums">{formatCents(c.amountCents, { cents: true })}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
