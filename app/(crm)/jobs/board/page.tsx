import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { easternYmd } from "@/lib/services/dispatch";
import { formatYmd } from "@/lib/format";
import { JOB_STATUS_LABEL, type RemodelStatus } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import { remodelBoard } from "@/lib/services/remodel-jobs";
import { MoveJob } from "./move-job";

export const metadata: Metadata = { title: "Jobs pipeline" };

// Column order and header colors. Cancelled jobs stay off the board (they're in the list under "Cancelled").
const COLUMNS: { status: RemodelStatus; head: string }[] = [
  { status: "estimating", head: "bg-indigo-50 border-indigo-100" },
  { status: "scheduled", head: "bg-sky-50 border-sky-100" },
  { status: "in_progress", head: "bg-amber-50 border-amber-100" },
  { status: "on_hold", head: "bg-rose-50 border-rose-100" },
  { status: "completed", head: "bg-emerald-50 border-emerald-100" },
];

/** Bulldog: every job as a card in its status column, with the money and materials at a glance. */
export default async function JobsBoardPage() {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/jobs");
  const jobs = await remodelBoard(user, current.id, easternYmd(new Date()));
  const onBoard = jobs.filter((j) => j.status !== "completed" || j.balanceCents > 0);
  const total = onBoard.reduce((s, j) => s + j.totalCents, 0);
  return (
    <div className="flex min-h-0 flex-1 flex-col p-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Jobs pipeline</h1>
          <p className="mt-0.5 text-sm text-gray-600">
            Jobs: <span className="font-semibold text-gray-900">{onBoard.length}</span>
            <span className="mx-2 text-gray-300">|</span>
            Total value: <span className="font-semibold text-gray-900">{formatCents(total)}</span>
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/jobs" className="btn-secondary">
            Jobs list
          </Link>
          <Link href="/jobs/new" className="btn-primary">
            New job
          </Link>
        </div>
      </div>
      <p className="mt-1 text-xs text-gray-500">Completed jobs stay here until they&apos;re paid in full.</p>

      <div className="mt-4 flex min-h-0 flex-1 gap-4 overflow-x-auto pb-2">
        {COLUMNS.map((col) => {
          const cards = onBoard.filter((j) => j.status === col.status);
          return (
            <section key={col.status} aria-label={JOB_STATUS_LABEL[col.status]} data-column={col.status} className="flex w-80 shrink-0 flex-col">
              <h2 className={`flex items-center gap-2 rounded-lg border px-4 py-3 font-semibold text-gray-900 ${col.head}`}>
                {JOB_STATUS_LABEL[col.status]}
                <span className="rounded-md border border-gray-200 bg-white px-2 text-sm">{cards.length}</span>
              </h2>
              <div className="mt-3 flex flex-1 flex-col gap-3 rounded-lg border border-gray-200 bg-gray-100/60 p-3">
                {cards.length === 0 && <p className="py-10 text-center text-sm text-gray-500">No jobs</p>}
                {cards.map((j) => (
                  <article key={j.id} className="card p-4">
                    <Link href={`/jobs/${j.id}`} className="font-semibold text-gray-900 hover:text-brand hover:underline">
                      {j.title}
                    </Link>
                    <p className="text-xs text-gray-500">{[j.number, j.street].filter(Boolean).join(" · ")}</p>
                    <div className="mt-3 rounded-md bg-gray-50 px-3 py-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-lg font-semibold tabular-nums">{formatCents(j.balanceCents)}</span>
                        {j.totalCents > 0 && <span className="text-xs text-gray-500">of {formatCents(j.totalCents)}</span>}
                      </div>
                      <p className="text-xs text-gray-600">{j.totalCents === 0 ? "No contract price yet" : j.balanceCents === 0 ? "Paid in full" : j.paidCents > 0 ? "Balance · partly paid" : "Balance"}</p>
                    </div>
                    <p className="mt-2 text-sm text-gray-700">{j.startDate ? `${formatYmd(j.startDate)}${j.endDate ? ` – ${formatYmd(j.endDate)}` : ""}` : <span className="text-amber-700">Not scheduled</span>}</p>
                    {j.itemsToCome > 0 && (
                      <p className="text-sm text-gray-700">
                        Materials: {j.itemsToCome} item{j.itemsToCome === 1 ? "" : "s"} not here yet
                      </p>
                    )}
                    <div className="mt-3 flex items-center justify-between gap-2 border-t border-gray-100 pt-3">
                      {j.customer ? (
                        <Link href={`/customers/${j.customer.id}`} className="truncate text-sm text-gray-700 hover:underline">
                          {j.customer.name}
                        </Link>
                      ) : (
                        <span />
                      )}
                      <MoveJob jobId={j.id} title={j.title} status={j.status as RemodelStatus} />
                    </div>
                  </article>
                ))}
              </div>
              <p className="mt-2 flex justify-between px-1 text-sm text-gray-600">
                <span>Value</span>
                <span className="font-medium tabular-nums">{formatCents(cards.reduce((s, j) => s + j.totalCents, 0))}</span>
              </p>
            </section>
          );
        })}
      </div>
    </div>
  );
}
