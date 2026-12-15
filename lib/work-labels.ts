// Labels and small sums for work logs, job costs and crew pay. Safe to import from client components.
import type { ExpenseCategory, PayType } from "@/generated/prisma/enums";
import { formatCents } from "@/lib/money";

export const EXPENSE_LABEL: Record<ExpenseCategory, string> = {
  materials: "Materials (no PO)",
  permit: "Permit",
  dump: "Dumpster or dump fee",
  rental: "Tool or equipment rental",
  fuel: "Fuel",
  subcontractor: "Subcontractor bill",
  other: "Other",
};
export const EXPENSE_CATEGORIES = Object.keys(EXPENSE_LABEL) as ExpenseCategory[];

/** "2 days at $200", "6.5 hours at $25 + 12% burden", "Job price" */
export function workLine(e: { payType: PayType; qty: number; rateCents: number; burdenBps?: number }) {
  if (e.payType === "job") return "Job price";
  const unit = e.payType === "day" ? "day" : "hour";
  return `${e.qty} ${unit}${e.qty === 1 ? "" : "s"} at ${formatCents(e.rateCents)}${e.burdenBps ? ` + ${e.burdenBps / 100}% burden` : ""}`;
}

/** Yearly total per payee at which a 1099-NEC is due: $600 through 2025, $2,000 for 2026 (indexed each year after). */
export const threshold1099Cents = (year: number) => (year <= 2025 ? 60_000 : 200_000);
