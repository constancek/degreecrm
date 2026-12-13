// Labels and colors for remodel jobs and purchase orders. Safe to import from client components.
import type { JobStatus, PoItemStatus, PoStatus } from "@/generated/prisma/enums";

export const REMODEL_STATUSES = ["estimating", "scheduled", "in_progress", "on_hold", "completed", "cancelled"] as const;
export type RemodelStatus = (typeof REMODEL_STATUSES)[number];

export const JOB_STATUS_LABEL: Record<JobStatus, string> = {
  estimating: "Estimating",
  unscheduled: "Unscheduled",
  scheduled: "Scheduled",
  in_progress: "In progress",
  on_hold: "On hold",
  completed: "Completed",
  invoiced: "Invoiced",
  paid: "Paid",
  cancelled: "Cancelled",
};
export const JOB_STATUS_TONE: Record<JobStatus, string> = {
  estimating: "bg-gray-100 text-gray-700",
  unscheduled: "bg-gray-100 text-gray-700",
  scheduled: "bg-sky-50 text-sky-800",
  in_progress: "bg-amber-50 text-amber-800",
  on_hold: "bg-rose-50 text-rose-800",
  completed: "bg-emerald-50 text-emerald-800",
  invoiced: "bg-sky-50 text-sky-800",
  paid: "bg-emerald-50 text-emerald-800",
  cancelled: "bg-gray-100 text-gray-600",
};

export const PO_STATUSES = ["draft", "ordered", "partial", "received", "cancelled"] as const satisfies readonly PoStatus[];
export const PO_STATUS_LABEL: Record<PoStatus, string> = {
  draft: "Draft",
  ordered: "Ordered",
  partial: "Partly received",
  received: "Received",
  cancelled: "Cancelled",
};
export const PO_STATUS_TONE: Record<PoStatus, string> = {
  draft: "bg-gray-100 text-gray-700",
  ordered: "bg-sky-50 text-sky-800",
  partial: "bg-amber-50 text-amber-800",
  received: "bg-emerald-50 text-emerald-800",
  cancelled: "bg-gray-100 text-gray-600",
};

export const ITEM_STATUSES = ["needed", "ordered", "backordered", "received", "installed", "returned"] as const satisfies readonly PoItemStatus[];
export const ITEM_STATUS_LABEL: Record<PoItemStatus, string> = {
  needed: "Needed",
  ordered: "Ordered",
  backordered: "Backordered",
  received: "Received",
  installed: "Installed",
  returned: "Returned",
};
export const ITEM_STATUS_TONE: Record<PoItemStatus, string> = {
  needed: "bg-rose-50 text-rose-800",
  ordered: "bg-sky-50 text-sky-800",
  backordered: "bg-orange-50 text-orange-800",
  received: "bg-emerald-50 text-emerald-800",
  installed: "bg-gray-800 text-white",
  returned: "bg-gray-100 text-gray-600",
};
/** Lines that aren't on site yet. */
export const OPEN_ITEM_STATUSES: PoItemStatus[] = ["needed", "ordered", "backordered"];
