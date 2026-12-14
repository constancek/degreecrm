import Link from "next/link";
import { labelClass } from "@/lib/job-label-colors";
import { Badge } from "@/components/ui/badge";
import { FilterBar } from "@/components/ui/filter-bar";
import { formatYmd } from "@/lib/format";
import { JOB_STATUS_LABEL, JOB_STATUS_TONE, REMODEL_STATUSES } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import { listRemodelJobs } from "@/lib/services/remodel-jobs";
import type { StaffActor } from "@/lib/session";

const FILTERS = [{ key: "open", label: "Open" }, ...REMODEL_STATUSES.map((s) => ({ key: s as string, label: JOB_STATUS_LABEL[s] })), { key: "all", label: "All" }];

/** Bulldog: remodel jobs with their materials at a glance. */
export async function RemodelJobs({ user, companyId, show, q }: { user: StaffActor; companyId: string; show: string; q: string }) {
  const filter = FILTERS.some((f) => f.key === show) ? (show as Parameters<typeof listRemodelJobs>[1]["filter"]) : "open";
  const jobs = await listRemodelJobs(user, { companyId, filter, q });
  return (
    <div className="mx-auto w-full max-w-6xl p-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Jobs</h1>
        <div className="flex items-center gap-4">
          <Link href="/jobs/checklists" className="text-sm text-brand underline">
            Templates and checklists
          </Link>
          <Link href="/jobs/new" className="btn-primary">
            New job
          </Link>
        </div>
      </div>
      <FilterBar path="/jobs" filters={FILTERS} filter={filter!} q={q} placeholder="Search job, customer, street" />
      {jobs.length === 0 ? (
        <p className="card mt-4 p-6 text-sm text-gray-600">{q ? `No jobs match “${q}”.` : filter === "open" ? "No open jobs. Add one to start its purchase orders." : "No jobs here."}</p>
      ) : (
        <div className="card mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">Job</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Start</th>
                <th className="px-4 py-2 text-right font-medium">Contract</th>
                <th className="px-4 py-2 text-right font-medium">On purchase orders</th>
                <th className="px-4 py-2 text-right font-medium">Not here yet</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {jobs.map((j) => {
                const over = j.materialsBudgetCents > 0 && j.committedCents > j.materialsBudgetCents;
                return (
                  <tr key={j.id}>
                    <td className="px-4 py-3">
                      <Link href={`/jobs/${j.id}`} className="font-medium text-brand hover:underline">
                        {j.title}
                      </Link>
                      <div className="text-xs text-gray-500">{[j.number, j.customer?.name !== j.title && j.customer?.name, j.property?.street].filter(Boolean).join(", ")}</div>
                      {j.labels.length > 0 && (
                      <span className="mt-1 flex flex-wrap gap-1">
                        {j.labels.map((l) => (
                          <span key={l.id} className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ring-1 ${labelClass(l.color)}`}>
                            {l.name}
                          </span>
                        ))}
                      </span>
                    )}
                    </td>
                    <td className="px-4 py-3">
                      <Badge label={JOB_STATUS_LABEL[j.status]} tone={JOB_STATUS_TONE[j.status]} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-600">{formatYmd(j.startDate)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{j.totalCents ? formatCents(j.totalCents) : ""}</td>
                    <td className={`px-4 py-3 text-right tabular-nums ${over ? "font-medium text-red-700" : ""}`}>
                      {formatCents(j.committedCents)}
                      {j.materialsBudgetCents > 0 && <div className="text-xs font-normal text-gray-500">of {formatCents(j.materialsBudgetCents)} budget</div>}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">{j.openItems || ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
