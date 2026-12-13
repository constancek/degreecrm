import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { FilterBar } from "@/components/ui/filter-bar";
import { formatDateTime } from "@/lib/format";
import { JOB_STATUS_LABEL, JOB_STATUS_TONE } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import { balanceCents, listJobs } from "@/lib/services/jobs";
import type { StaffActor } from "@/lib/session";

const FILTERS = [
  { key: "open", label: "Open", statuses: ["unscheduled", "scheduled", "in_progress"] },
  { key: "unscheduled", label: "Unscheduled", statuses: ["unscheduled"] },
  { key: "scheduled", label: "Scheduled", statuses: ["scheduled"] },
  { key: "in_progress", label: "In progress", statuses: ["in_progress"] },
  { key: "completed", label: "Finished, not paid", statuses: ["completed", "invoiced"] },
  { key: "paid", label: "Paid", statuses: ["paid"] },
  { key: "all", label: "All", statuses: null },
] as const;

/** Degree: jobs from signed estimates, as a table with status filters and search. */
export async function ServiceJobs({ user, show, q }: { user: StaffActor; show: string; q: string }) {
  const f = FILTERS.find((x) => x.key === show) ?? FILTERS[0];
  const all = await listJobs(user, f.statuses ? { status: [...f.statuses] } : {});
  const needle = q.trim().toLowerCase();
  const jobs = needle
    ? all.filter((j) => [j.number, j.title, j.lead.customer.name, j.lead.property?.street].some((v) => v?.toLowerCase().includes(needle)))
    : all;
  const now = new Date();
  return (
    <div className="mx-auto w-full max-w-6xl p-4">
      <h1 className="text-2xl font-semibold tracking-tight">Jobs</h1>
      <FilterBar path="/jobs" filters={FILTERS} filter={f.key} q={q} placeholder="Search job, customer, street" />
      {jobs.length === 0 ? (
        <div className="card mt-4 p-8 text-center">
          <p className="font-medium text-gray-900">{q ? `No jobs match “${q}”.` : "No jobs here."}</p>
          <p className="mt-1 text-sm text-gray-600">A job is made when a customer signs an estimate and pays the deposit.</p>
          <Link href="/pipeline" className="btn-secondary mt-4 inline-flex">
            Go to the pipeline
          </Link>
        </div>
      ) : (
        <div className="card mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">Job</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium">Next visit</th>
                <th className="px-4 py-2 font-medium">Tech</th>
                <th className="px-4 py-2 text-right font-medium">Total</th>
                <th className="px-4 py-2 text-right font-medium">Still owed</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {jobs.map((j) => {
                const next = j.visits.find((v) => v.end > now);
                const owed = balanceCents(j);
                return (
                  <tr key={j.id}>
                    <td className="px-4 py-3">
                      <Link href={`/jobs/${j.id}`} className="font-medium text-brand hover:underline">
                        {j.lead.customer.name}
                      </Link>
                      <div className="text-xs text-gray-500">{[j.number, j.title, j.lead.property?.street].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge label={JOB_STATUS_LABEL[j.status]} tone={JOB_STATUS_TONE[j.status]} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-gray-600">{next ? formatDateTime(next.start) : j.status === "unscheduled" ? "Needs scheduling" : ""}</td>
                    <td className="px-4 py-3 text-gray-600">{j.assignedTo?.name ?? ""}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCents(j.totalCents)}</td>
                    <td className={`px-4 py-3 text-right tabular-nums ${owed > 0 ? "font-medium" : "text-gray-500"}`}>{owed > 0 ? formatCents(owed) : "Paid"}</td>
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
