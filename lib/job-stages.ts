// Bulldog's Jobs Pipeline columns (DripJobs: Project Accepted, Project Scheduled, Materials Pending, Project In Progress,
// Project Complete), plus our On Hold and Estimating, shown only when a job is in them. Pure (client-safe).
//
// The job's status still drives every rule (reminders, costing, completedAt). A column is worked out from the status;
// the three "scheduled" columns are told apart by `Job.jobStage` (set when the office moves the card) or, when that is
// empty, by whether the job has a start date (none = Project Accepted, which is where an approved proposal lands).

import type { JobStatus } from "@/generated/prisma/enums";

export const JOB_COLUMNS = [
  { key: "accepted", label: "Project Accepted", status: "scheduled", head: "bg-emerald-50 border-emerald-100" },
  { key: "scheduled", label: "Project Scheduled", status: "scheduled", head: "bg-sky-50 border-sky-100" },
  { key: "materials", label: "Materials Pending", status: "scheduled", head: "bg-amber-50 border-amber-100" },
  { key: "in_progress", label: "Project In Progress", status: "in_progress", head: "bg-violet-50 border-violet-100" },
  { key: "complete", label: "Project Complete", status: "completed", head: "bg-green-50 border-green-100" },
  { key: "on_hold", label: "On Hold", status: "on_hold", head: "bg-rose-50 border-rose-100" },
  { key: "estimating", label: "Estimating", status: "estimating", head: "bg-indigo-50 border-indigo-100" },
] as const satisfies readonly { key: string; label: string; status: JobStatus; head: string }[];

export type JobColumn = (typeof JOB_COLUMNS)[number]["key"];
/** Always on the board, in this order (DripJobs' five). The rest appear when they have cards. */
export const MAIN_COLUMNS: JobColumn[] = ["accepted", "scheduled", "materials", "in_progress", "complete"];
export const SCHEDULED_STAGES = ["accepted", "scheduled", "materials"] as const;
export const JOB_COLUMN_LABEL = Object.fromEntries(JOB_COLUMNS.map((c) => [c.key, c.label])) as Record<JobColumn, string>;
export const isJobColumn = (k: string): k is JobColumn => JOB_COLUMNS.some((c) => c.key === k);
export const columnStatus = (k: JobColumn): JobStatus => JOB_COLUMNS.find((c) => c.key === k)!.status;

/** Which column a remodel job is in; null for cancelled. */
export function jobColumn(j: { status: string; jobStage?: string | null; startDate?: string | null }): JobColumn | null {
  switch (j.status) {
    case "scheduled":
    case "unscheduled":
      return (SCHEDULED_STAGES as readonly string[]).includes(j.jobStage ?? "") ? (j.jobStage as JobColumn) : j.startDate ? "scheduled" : "accepted";
    case "in_progress":
      return "in_progress";
    case "completed":
      return "complete";
    case "on_hold":
      return "on_hold";
    case "estimating":
      return "estimating";
    default:
      return null;
  }
}
