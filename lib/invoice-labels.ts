// Invoice sums and labels. Safe to import from client components.
import type { InvoicePayMethod, InvoiceStatus, PlanBilling } from "@/generated/prisma/enums";
import { lineTotalCents } from "@/lib/money";

export const PAY_METHOD_LABEL: Record<InvoicePayMethod, string> = {
  check: "Check",
  zelle: "Zelle",
  cash: "Cash",
  card: "Card",
  bank: "Bank transfer",
  cashapp: "Cash App",
  financing: "Financing",
  other: "Other",
};
export const PAY_METHODS = Object.keys(PAY_METHOD_LABEL) as InvoicePayMethod[];

export type InvoiceState = "draft" | "sent" | "overdue" | "partial" | "paid" | "void";
export const INVOICE_STATE_LABEL: Record<InvoiceState, string> = { draft: "Draft", sent: "Sent", overdue: "Overdue", partial: "Partly paid", paid: "Paid", void: "Void" };
export const INVOICE_STATE_TONE: Record<InvoiceState, string> = {
  draft: "bg-gray-100 text-gray-700",
  sent: "bg-sky-50 text-sky-800",
  overdue: "bg-rose-50 text-rose-800",
  partial: "bg-amber-50 text-amber-800",
  paid: "bg-emerald-50 text-emerald-800",
  void: "bg-gray-100 text-gray-600",
};

type Sums = { status: InvoiceStatus; dueOn: string; taxCents: number; items: { qty: number; unitCents: number }[]; payments: { amountCents: number; refundedCents?: number }[] };

/** Total, received, still owed, and where it stands on `today` (YYYY-MM-DD). */
export function invoiceSums(inv: Sums, today: string) {
  const subtotalCents = inv.items.reduce((s, i) => s + lineTotalCents(i), 0);
  const totalCents = subtotalCents + inv.taxCents;
  // Money refunded through Stripe no longer counts as paid.
  const paidCents = inv.payments.reduce((s, p) => s + p.amountCents - (p.refundedCents ?? 0), 0);
  const balanceCents = inv.status === "void" ? 0 : totalCents - paidCents;
  const state: InvoiceState =
    inv.status !== "sent" ? inv.status : balanceCents <= 0 ? "paid" : inv.dueOn < today ? "overdue" : paidCents > 0 ? "partial" : "sent";
  return { subtotalCents, totalCents, paidCents, balanceCents, state };
}

export const perBilling = (b: PlanBilling) => (b === "monthly" ? "a month" : "a year");
