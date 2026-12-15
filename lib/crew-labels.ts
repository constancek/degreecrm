// Labels for crew screens. Safe to import from client components.
import type { PayoutMethod, PayType, WorkerDocKind, WorkerKind, WorkerStatus } from "@/generated/prisma/enums";
import { formatCents } from "@/lib/money";

export const WORKER_STATUS_LABEL: Record<WorkerStatus, string> = {
  invited: "Invited",
  in_progress: "Filling out",
  submitted: "Ready for review",
  needs_changes: "Needs changes",
  approved: "Approved",
  inactive: "Inactive",
};
export const WORKER_STATUS_TONE: Record<WorkerStatus, string> = {
  invited: "bg-gray-100 text-gray-700",
  in_progress: "bg-sky-50 text-sky-800",
  submitted: "bg-amber-50 text-amber-800",
  needs_changes: "bg-rose-50 text-rose-800",
  approved: "bg-emerald-50 text-emerald-800",
  inactive: "bg-gray-100 text-gray-600",
};
export const WORKER_KIND_LABEL: Record<WorkerKind, string> = { sub: "1099 sub", day_laborer: "Day laborer", employee: "Employee" };
export const PAYOUT_LABEL: Record<PayoutMethod, string> = { zelle: "Zelle", cashapp: "Cash App", check: "Check", cash: "Cash", direct_deposit: "Direct deposit" };
export const DOC_LABEL: Record<WorkerDocKind, string> = {
  id_front: "Photo ID (front)",
  id_back: "Photo ID (back)",
  coi: "General liability insurance",
  wc_cert: "Workers' comp certificate",
  wc_exemption: "Workers' comp exemption",
  license: "Trade license",
  other: "Other",
};
export const DOC_KINDS = Object.keys(DOC_LABEL) as WorkerDocKind[];
export type DocInfo = Partial<Record<"carrier" | "policyNumber" | "licenseNumber" | "licenseState" | "note", string>>;

export const TRADES = ["General labor", "Demo", "Helper", "Carpentry", "Drywall", "Painting", "Tile", "Flooring", "Plumbing", "Electrical", "HVAC", "Roofing", "Concrete", "Cabinets", "Countertops"];

export function payLine(w: { payType: PayType; payRateCents: number }) {
  if (w.payType === "job") return w.payRateCents ? `Per job (usually ${formatCents(w.payRateCents)})` : "Per job";
  if (!w.payRateCents) return "Rate not set";
  return `${formatCents(w.payRateCents)} ${w.payType === "day" ? "a day" : "an hour"}`;
}

/** Whole days until a YYYY-MM-DD date, counted from today in Cincinnati. Negative = past. */
export function daysUntil(ymd: string, now = new Date()) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
  return Math.round((Date.parse(`${ymd}T12:00:00Z`) - Date.parse(`${today}T12:00:00Z`)) / 86_400_000);
}
