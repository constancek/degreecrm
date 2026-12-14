"use client";

import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import Link from "next/link";
import { useState, useTransition } from "react";
import { JOB_STATUS_LABEL } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import { QUOTE_STATUS_LABEL } from "@/lib/quote-math";
import type { DripJobsSummary } from "@/lib/services/dripjobs-import";
import { importDripJobsAction, previewDripJobsAction } from "./dripjobs-actions";

const n = (count: number, one: string, many = `${one}s`) => `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;

/** Settings → Copy from DripJobs: pick the copy file, see what it holds, then copy it in. */
export function DripJobsImport() {
  const [text, setText] = useState("");
  const [found, setFound] = useState<DripJobsSummary>();
  const [done, setDone] = useState<DripJobsSummary>();
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  function pick(file: File | undefined) {
    setFound(undefined);
    setDone(undefined);
    setError("");
    if (!file) return;
    if (file.size > 3_000_000) return setError("That file is too large.");
    start(async () => {
      const t = await file.text();
      setText(t);
      const r = await previewDripJobsAction(t);
      if ("error" in r) setError(r.error);
      else setFound(r);
    });
  }
  const save = () =>
    start(async () => {
      const r = await importDripJobsAction(text);
      if ("error" in r) return setError(r.error);
      setFound(undefined);
      setDone(r);
    });
  const and = (parts: string[]) => (parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? ""));
  const nothingNew = found && !found.customers.add && !found.notes && !found.jobs.add && !found.deals.add && !found.quotes.add && !found.changeOrders.add;

  return (
    <section className="card space-y-4 p-4">
      <div>
        <h2 className="font-semibold">Copy from DripJobs</h2>
        <p className="mt-1 text-sm text-gray-600">
          Brings Bulldog&apos;s customers, notes and texts, sales deals, jobs, proposals, invoices and payments over from DripJobs. You see what&apos;s in the file before
          anything is saved. Nobody is texted or emailed, nothing goes to QuickBooks, and copying the same file again adds nothing twice.
          People already in the CRM with the same phone or email are kept as they are, and their DripJobs jobs are added to them.
        </p>
      </div>
      <label className="block">
        <span className="label">DripJobs copy file (.json)</span>
        <input type="file" accept=".json,application/json" disabled={pending} onChange={(e) => pick(e.target.files?.[0])} className="input" />
      </label>
      <div aria-live="polite" className="space-y-3 text-sm">
        {pending && <p className="text-gray-600">{found ? "Copying…" : "Reading the file…"}</p>}
        {error && <p className="text-rose-700">{error}</p>}
        {done && (
          <p>
            Copied:{" "}
            {and([
              n(done.customers.add, "new customer"),
              n(done.notes, "note"),
              n(done.jobs.add, "job"),
              n(done.invoices, "invoice"),
              n(done.payments.count, "payment"),
              ...(done.deals.add > 0 ? [n(done.deals.add, "sales deal")] : []),
              ...(done.quotes.add > 0 ? [n(done.quotes.add, "proposal")] : []),
              ...(done.changeOrders.add > 0 ? [n(done.changeOrders.add, "change order")] : []),
            ])}
            .{" "}
            {done.quotes.add > 0 && (
              <>
                <Link href="/quotes" className="text-brand underline">
                  See the proposals
                </Link>
                {" · "}
              </>
            )}
            {done.deals.add > 0 && (
              <>
                <Link href="/sales" className="text-brand underline">
                  See the sales pipeline
                </Link>
                {" · "}
              </>
            )}
            <Link href="/jobs/board" className="text-brand underline">
              See the jobs pipeline
            </Link>
          </p>
        )}
        {found && !pending && (
          <>
            {nothingNew ? (
              <p className="font-medium">Everything in this file is already here.</p>
            ) : (
              <ul className="list-disc space-y-1 pl-5">
                <li>
                  {n(found.customers.add, "new customer")}
                  {found.customers.matched > 0 && `, plus ${n(found.customers.matched, "person", "people")} already in the CRM (matched by phone or email)`}
                </li>
                <li>{n(found.notes, "note")} on customers</li>
                <li>
                  {n(found.jobs.add, "Bulldog job")}:{" "}
                  {Object.entries(found.jobs.byStatus)
                    .map(([s, c]) => `${c} ${JOB_STATUS_LABEL[s as keyof typeof JOB_STATUS_LABEL].toLowerCase()}`)
                    .join(", ")}
                </li>
                <li>
                  {n(found.invoices, "invoice")} with {n(found.payments.count, "payment")}: {formatCents(found.payments.cents, { cents: true })} received,{" "}
                  {formatCents(found.owedCents, { cents: true })} still owed
                </li>
                {found.deals.add > 0 && (
                  <li>
                    {n(found.deals.add, "sales deal")} worth {formatCents(found.deals.valueCents, { cents: true })}:{" "}
                    {Object.entries(found.deals.byStage)
                      .map(([s, c]) => `${c} ${DEAL_STAGE_LABEL[s as keyof typeof DEAL_STAGE_LABEL]}`)
                      .join(", ")}
                  </li>
                )}
                {found.quotes.add > 0 && (
                  <li>
                    {n(found.quotes.add, "proposal")} with {n(found.quotes.lines, "line")}:{" "}
                    {Object.entries(found.quotes.byStatus)
                      .map(([s, c]) => `${c} ${QUOTE_STATUS_LABEL[s as keyof typeof QUOTE_STATUS_LABEL].toLowerCase()}`)
                      .join(", ")}
                    . Approved ones are copied as approved; nothing is scheduled, invoiced or sent again.
                  </li>
                )}
                {found.changeOrders.add > 0 && <li>{n(found.changeOrders.add, "change order")} on those proposals (job totals aren&apos;t raised again)</li>}
                {found.quotes.already > 0 && <li>{n(found.quotes.already, "proposal")} copied before, left as they are</li>}
                {found.jobs.already > 0 && <li>{n(found.jobs.already, "job")} copied before, left as they are</li>}
                {found.deals.already > 0 && <li>{n(found.deals.already, "deal")} copied before, left as they are</li>}
              </ul>
            )}
            {found.flags.length > 0 && (
              <div className="rounded-md bg-amber-50 p-3 text-amber-900">
                <p className="font-medium">To check after copying</p>
                <ul className="mt-1 list-disc pl-5">
                  {found.flags.map((f) => (
                    <li key={f}>{f}</li>
                  ))}
                </ul>
              </div>
            )}
            {!nothingNew && (
              <button type="button" className="btn-primary" onClick={save}>
                Copy it all in
              </button>
            )}
          </>
        )}
      </div>
    </section>
  );
}
