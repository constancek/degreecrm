// What the customer portal calls a proposal or invoice (DripJobs-style pills: PENDING, SCHEDULED, PARTIALLY PAID…). Pure.

import type { InvoiceState } from "@/lib/invoice-labels";

type Pill = { label: string; tone: string; stripe: string; solid: string };
const AMBER: Omit<Pill, "label"> = { tone: "bg-amber-100 text-amber-800", stripe: "#f5b82e", solid: "bg-amber-400 text-amber-950" };
const BLUE: Omit<Pill, "label"> = { tone: "bg-blue-100 text-blue-800", stripe: "#3b82f6", solid: "bg-blue-500 text-white" };
const GREEN: Omit<Pill, "label"> = { tone: "bg-emerald-100 text-emerald-800", stripe: "#22a06b", solid: "bg-emerald-500 text-white" };
const RED: Omit<Pill, "label"> = { tone: "bg-red-100 text-red-700", stripe: "#e5484d", solid: "bg-red-500 text-white" };
const GRAY: Omit<Pill, "label"> = { tone: "bg-gray-100 text-gray-700", stripe: "#9ca3af", solid: "bg-gray-400 text-white" };

/** An accepted proposal shows where its job is, as DripJobs does (Scheduled, In progress, Completed). */
export function proposalPill(status: string, expired: boolean, jobStatus?: string | null): Pill {
  if (status === "sent") return expired ? { label: "Expired", ...RED } : { label: "Pending", ...AMBER };
  if (status === "rejected") return { label: "Rejected", ...RED };
  if (status === "archived") return { label: "Archived", ...GRAY };
  if (status === "accepted") {
    if (jobStatus === "scheduled") return { label: "Scheduled", ...BLUE };
    if (jobStatus === "in_progress") return { label: "In progress", ...BLUE };
    if (jobStatus === "on_hold") return { label: "On hold", ...GRAY };
    if (jobStatus === "completed" || jobStatus === "invoiced" || jobStatus === "paid") return { label: "Completed", ...GREEN };
    if (jobStatus === "cancelled") return { label: "Cancelled", ...GRAY };
    return { label: "Approved", ...GREEN };
  }
  return { label: "Draft", ...GRAY };
}

export function invoicePill(state: InvoiceState, offlineRequested = false): Pill {
  if (offlineRequested && state !== "paid" && state !== "void") return { label: "Offline requested", ...BLUE };
  switch (state) {
    case "paid":
      return { label: "Paid", ...GREEN };
    case "partial":
      return { label: "Partially paid", ...AMBER };
    case "overdue":
      return { label: "Overdue", ...RED };
    case "void":
      return { label: "Void", ...GRAY };
    case "draft":
      return { label: "Draft", ...GRAY };
    default:
      return { label: "Open", ...BLUE };
  }
}
