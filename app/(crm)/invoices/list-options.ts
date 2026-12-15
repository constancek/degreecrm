import { parseDollars } from "@/lib/money";
import type { AmountFilter, InvoiceFilter } from "@/lib/services/invoices";

export const INVOICE_FILTERS = [
  { key: "unpaid", label: "Open" },
  { key: "draft", label: "Draft" },
  { key: "overdue", label: "Overdue" },
  { key: "partial", label: "Partly paid" },
  { key: "offline", label: "Offline requested" },
  { key: "paid", label: "Paid" },
  { key: "void", label: "Void" },
  { key: "all", label: "All" },
];

/** ?show=&q=&by=amount|paid|balance&op=eq|lt|gt&amt=12.50 -> listInvoices options. A half-filled amount filter is ignored. */
export function invoiceListOptions(sp: Record<string, string | string[] | undefined>) {
  const one = (k: string) => String((Array.isArray(sp[k]) ? sp[k]![0] : sp[k]) ?? "");
  const show = one("show") || "unpaid";
  const filter = (INVOICE_FILTERS.some((f) => f.key === show) ? show : "unpaid") as InvoiceFilter;
  const by = one("by");
  const op = one("op") || "eq";
  const cents = parseDollars(one("amt"));
  const amount: AmountFilter | undefined =
    (by === "amount" || by === "paid" || by === "balance") && (op === "eq" || op === "lt" || op === "gt") && cents != null && one("amt").trim() ? { field: by, op, cents } : undefined;
  return { filter, q: one("q"), amount };
}
