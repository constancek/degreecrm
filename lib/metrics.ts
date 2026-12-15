// Bulldog's Metrics and Reports (DripJobs "Metrics"): dates, the five reports' columns and filters, and grouping.
// Pure: pages, the CSV route, client parts and services/metrics.ts share it.

import { DATE_RANGES, rangeDays, type DateRange } from "@/lib/sales-list";
import { isYmd } from "@/lib/ymd";

export type Span = { from: string; to: string };
type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => String((Array.isArray(v) ? v[0] : v) ?? "").trim().slice(0, 200);
const shift = (ymd: string, days: number) => new Date(Date.parse(ymd) + days * 86_400_000).toISOString().slice(0, 10);

export const PERIODS = [
  ["today", "Today"],
  ["week", "Week"],
  ["last_week", "Last week"],
  ["month", "Month"],
  ["last_month", "Last month"],
  ["ytd", "Year to date"],
  ["all", "All"],
] as const;
export type Period = (typeof PERIODS)[number][0];

/** Before the company existed: "All" starts here. */
const START = "2000-01-01";

/** ?period= or ?from=&to=; anything else = the last 30 days. Weeks start on Sunday, both ends are included. */
export function metricsSpan(sp: Params, today: string): Span & { period: Period | "custom" | "" } {
  const from = one(sp.from);
  const to = one(sp.to);
  if (isYmd(from) && isYmd(to) && from <= to) return { from, to, period: "custom" };
  const week = shift(today, -new Date(`${today}T12:00:00Z`).getUTCDay());
  const month = `${today.slice(0, 8)}01`;
  const period = one(sp.period) as Period;
  switch (period) {
    case "today":
      return { from: today, to: today, period };
    case "week":
      return { from: week, to: today, period };
    case "last_week":
      return { from: shift(week, -7), to: shift(week, -1), period };
    case "month":
      return { from: month, to: today, period };
    case "last_month": {
      const to = shift(month, -1);
      return { from: `${to.slice(0, 8)}01`, to, period };
    }
    case "ytd":
      return { from: `${today.slice(0, 4)}-01-01`, to: today, period };
    case "all":
      return { from: START, to: today, period };
    default:
      return { from: shift(today, -29), to: today, period: "" };
  }
}

/** The same number of days right before; null for "All". */
export function spanBefore(s: Span): Span | null {
  if (s.from === START) return null;
  const days = Math.round((Date.parse(s.to) - Date.parse(s.from)) / 86_400_000) + 1;
  return { from: shift(s.from, -days), to: shift(s.from, -1) };
}
export const isAllTime = (s: Span) => s.from === START;

// ---- Reports -------------------------------------------------------------------------------------

type Kind = "text" | "money" | "date" | "number";
export type Column = { key: string; label: string; kind?: Kind };
const c = (key: string, label: string, kind?: Kind): Column => ({ key, label, kind });
const CONTACT = [c("contact", "Contact name"), c("email", "Email"), c("phone", "Phone")];

export const FILTERS = {
  owner: "Salesperson",
  label: "Label",
  source: "Lead source",
  zip: "ZIP code",
  crew: "Crew",
  record: "Record type",
  product: "Product or service",
  type: "Type",
  stage: "Deal stage",
  appt: "Linked to appointment",
  amount: "Amount",
  status: "Status",
  acceptance: "Acceptance",
} as const;
export type FilterKey = keyof typeof FILTERS;

export const REPORTS = {
  leads: {
    label: "Leads",
    noun: ["lead", "leads"],
    about: "New contacts with a deal, job or appointment, by the day the contact was added.",
    columns: [...CONTACT, c("source", "Lead source"), c("labels", "Label"), c("owner", "Salesperson"), c("deal", "Deal name"), c("created", "Created", "date"), c("appt", "Appointment", "date"), c("status", "Status")],
    filters: ["owner", "label", "source", "appt", "status"],
  },
  closed: {
    label: "Closed Deals",
    noun: ["deal", "deals"],
    about: "Proposals approved, by the day they were approved.",
    columns: [...CONTACT, c("owner", "Salesperson"), c("deal", "Deal name"), c("zip", "ZIP code"), c("source", "Lead source"), c("status", "Proposal status"), c("date", "Approved", "date"), c("value", "Total value", "money"), c("job", "Linked job")],
    filters: ["owner", "label", "source", "zip"],
  },
  sales: {
    label: "Sales",
    noun: ["sale", "sales"],
    about: "Approved proposals and change orders, by the day they were approved, and invoices for work without a proposal, by invoice date.",
    columns: [c("deal", "Project name"), c("value", "Total value", "money"), c("owner", "Salesperson"), ...CONTACT, c("source", "Lead source"), c("zip", "ZIP code"), c("crew", "Crew"), c("status", "Status"), c("scheduled", "Scheduled", "date"), c("date", "Sold", "date"), c("record", "Record type")],
    filters: ["owner", "label", "source", "record", "acceptance", "zip", "crew"],
  },
  production: {
    label: "Production",
    noun: ["item", "items"],
    about: "The lines of everything sold: products and services, before discounts and tax.",
    columns: [c("deal", "Deal name"), ...CONTACT, c("owner", "Salesperson"), c("type", "Type"), c("product", "Product or service"), c("qty", "Quantity", "number"), c("value", "Amount", "money"), c("date", "Sold", "date"), c("status", "Status"), c("source", "Lead source")],
    filters: ["owner", "label", "source", "product", "type"],
  },
  proposals: {
    label: "Total Proposals Sent",
    noun: ["proposal", "proposals"],
    about: "Proposals sent to customers, by the day they were sent. Archived ones are left out.",
    columns: [c("number", "Proposal"), ...CONTACT, c("owner", "Salesperson"), c("deal", "Deal name"), c("source", "Lead source"), c("sent", "Sent", "date"), c("sentBy", "Sent by"), c("appt", "Appointment linked"), c("status", "Status"), c("value", "Proposal value", "money"), c("delivery", "Delivery"), c("acceptance", "Acceptance")],
    filters: ["owner", "label", "source", "zip", "stage", "appt", "amount", "status", "acceptance"],
  },
} as const satisfies Record<string, { label: string; noun: [string, string]; about: string; columns: Column[]; filters: FilterKey[] }>;
export type ReportKey = keyof typeof REPORTS;
export const isReport = (k: string): k is ReportKey => Object.hasOwn(REPORTS, k);

/** [from, below) in cents. */
export const AMOUNT_BANDS: Record<string, [number, number]> = {
  "Under $1,000": [-Infinity, 100_000],
  "$1,000 to $4,999": [100_000, 500_000],
  "$5,000 to $9,999": [500_000, 1_000_000],
  "$10,000 to $24,999": [1_000_000, 2_500_000],
  "$25,000 to $49,999": [2_500_000, 5_000_000],
  "$50,000 to $99,999": [5_000_000, 10_000_000],
  "$100,000 and up": [10_000_000, Infinity],
};
export const amountBand = (cents: number) => Object.entries(AMOUNT_BANDS).find(([, [a, b]]) => cents >= a && cents < b)![0];

export type ReportQuery = { range: DateRange | "custom" | ""; span: Span | null; filters: Partial<Record<FilterKey, string>> };

/** A report's address: ?range= or ?from=&to= (none = anytime), plus its own filters. */
export function parseReport(key: ReportKey, sp: Params, today: string): ReportQuery {
  const filters: ReportQuery["filters"] = {};
  for (const f of REPORTS[key].filters) if (one(sp[f])) filters[f] = one(sp[f]);
  const [from, to] = [one(sp.from), one(sp.to)];
  const range = one(sp.range);
  if (range === "any") return { range: "", span: null, filters };
  if (range && range !== "custom" && DATE_RANGES.some(([k]) => k === range)) return { range: range as DateRange, span: rangeDays(range as DateRange, today), filters };
  if (isYmd(from) && isYmd(to) && from <= to) return { range: "custom", span: { from, to }, filters };
  return { range: "", span: null, filters };
}

export function reportHref(key: ReportKey, span: Span | null, filters: Partial<Record<FilterKey, string>> = {}) {
  const q = new URLSearchParams({ report: key });
  if (span && !isAllTime(span)) {
    q.set("from", span.from);
    q.set("to", span.to);
  }
  for (const [k, v] of Object.entries(filters)) if (v) q.set(k, v);
  return `/metrics/reports?${q}`;
}

// ---- Metric cards --------------------------------------------------------------------------------

/** One line of a card. `share` 0..100: of the total (amounts) or of its own tries (rates). */
export type MetricRow = { label: string; value: number; share: number | null; of?: number; href: string | null };
export const percentOf = (n: number, of: number) => (of > 0 ? Math.round((n / of) * 100) : 0);

/** Adds up `pick` per label, biggest first. */
export function addUp<T>(rows: T[], label: (r: T) => string, pick: (r: T) => number): { label: string; value: number }[] {
  const out = new Map<string, number>();
  for (const r of rows) out.set(label(r), (out.get(label(r)) ?? 0) + pick(r));
  return [...out].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}
