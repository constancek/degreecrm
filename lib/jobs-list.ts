// Bulldog's Jobs List and Jobs Pipeline filters (DripJobs layout). Pure: pages, client parts and services share it.

import type { InvoiceState } from "./invoice-labels";
import { JOB_COLUMN_LABEL, isJobColumn, type JobColumn } from "./job-stages";
import { DATE_RANGES, rangeDays, type DateRange } from "./sales-list";

export const JOB_LIST_COLUMNS = [
  ["status", "Status"],
  ["label", "Label"],
  ["job", "Job"],
  ["address", "Job address"],
  ["business", "Business"],
  ["customer", "Customer name"],
  ["email", "Email"],
  ["phone", "Phone number"],
  ["salesperson", "Salesperson"],
  ["pm", "Project manager"],
  ["crew", "Crew"],
  ["proposal", "Proposal"],
  ["invoice", "Invoice"],
  ["invoice_status", "Invoice status"],
  ["amount", "Amount"],
  ["paid", "Paid"],
  ["balance", "Balance"],
  ["stage", "Job stage"],
  ["stage_date", "Job stage date"],
  ["signed", "Proposal signed"],
  ["scheduled", "Job scheduled"],
  ["started", "Job started"],
  ["completed", "Job completed"],
  ["source", "Lead source"],
  ["changed", "Last change"],
  ["on_order", "On purchase orders"],
  ["to_come", "Not here yet"],
] as const;
export type JobListColumn = (typeof JOB_LIST_COLUMNS)[number][0];
export const JOB_LIST_COLUMN_LABEL = Object.fromEntries(JOB_LIST_COLUMNS) as Record<JobListColumn, string>;
const ALL = JOB_LIST_COLUMNS.map(([k]) => k);
export const isJobListColumn = (v: string): v is JobListColumn => (ALL as string[]).includes(v);
export const MONEY_COLUMNS: JobListColumn[] = ["amount", "paid", "balance", "on_order"];

/** Built-in views; people save their own next to these. Default = DripJobs' columns, in its order. */
export const JOB_VIEWS: { id: string; name: string; columns: JobListColumn[] }[] = [
  { id: "default", name: "Default", columns: ALL.filter((c) => !["source", "changed", "on_order", "to_come"].includes(c)) },
  { id: "production", name: "Production", columns: ["job", "stage", "address", "pm", "crew", "scheduled", "started", "completed", "to_come"] },
  { id: "money", name: "Money", columns: ["job", "customer", "stage", "amount", "paid", "balance", "invoice", "invoice_status", "on_order"] },
];

export function pickJobColumns(cols: string | undefined, fallback: JobListColumn[] = JOB_VIEWS[0]!.columns): JobListColumn[] {
  const picked = (cols ?? "").split(",").filter(isJobListColumn);
  return picked.length ? [...new Set(picked)] : fallback;
}

export type JobFilters = {
  q: string;
  salesperson: string;
  pm: string;
  crew: string;
  label: string;
  /** A board column, or "cancelled". */
  stage: JobColumn | "cancelled" | "";
  source: string;
  created: DateRange | "";
  changed: DateRange | "";
  archived: boolean;
};
export const NO_JOB_FILTERS: JobFilters = { q: "", salesperson: "", pm: "", crew: "", label: "", stage: "", source: "", created: "", changed: "", archived: false };

type Params = Record<string, unknown>;
const one = (v: unknown) => String((Array.isArray(v) ? v[0] : v) ?? "").trim().slice(0, 200);
const range = (v: string) => (DATE_RANGES.some(([k]) => k === v) ? (v as DateRange | "") : "");

/** From the address, or from a saved preset (where `archived` is a boolean). */
export function parseJobFilters(sp: Params): JobFilters {
  const stage = one(sp.stage);
  return {
    q: one(sp.q),
    salesperson: one(sp.salesperson),
    pm: one(sp.pm),
    crew: one(sp.crew),
    label: one(sp.label),
    stage: isJobColumn(stage) || stage === "cancelled" ? stage : "",
    source: one(sp.source),
    created: range(one(sp.created)),
    changed: range(one(sp.changed)),
    archived: sp.archived === true || one(sp.archived) === "1",
  };
}

export function jobFiltersQuery(f: JobFilters): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) out.set(k, v === true ? "1" : String(v));
  return out.toString();
}

/** What the filters look at on a job. */
export type FilterableJob = {
  title: string;
  number: string | null;
  column: JobColumn | null;
  salespersonId: string | null;
  projectManager: { id: string } | null;
  crew: { id: string } | null;
  labels: { id: string }[];
  source: string;
  customer: { name: string; email: string; phone: string } | null;
  address: string;
  archived: boolean;
  /** Eastern days. */
  createdDay: string;
  changedDay: string;
};

/**
 * Does a job match? "none" = nobody / nothing. Cancelled jobs show only when asked for (stage or a search), archived ones
 * only with "Show archived".
 */
export function matchesJob(f: JobFilters, j: FilterableJob, today: string): boolean {
  const same = (want: string, have: string | null | undefined) => !want || (want === "none" ? !have : have === want);
  const within = (r: DateRange | "", day: string) => {
    if (!r) return true;
    const { from, to } = rangeDays(r, today);
    return day >= from && day <= to;
  };
  if (j.archived && !f.archived) return false;
  if (f.stage === "cancelled" ? j.column !== null : f.stage ? j.column !== f.stage : j.column === null && !f.q) return false;
  const q = f.q.toLowerCase();
  const digits = q.replace(/\D/g, "");
  return (
    same(f.salesperson, j.salespersonId) &&
    same(f.pm, j.projectManager?.id) &&
    same(f.crew, j.crew?.id) &&
    (!f.label || (f.label === "none" ? j.labels.length === 0 : j.labels.some((l) => l.id === f.label))) &&
    same(f.source === "none" ? "none" : f.source.toLowerCase(), j.source.toLowerCase()) &&
    within(f.created, j.createdDay) &&
    within(f.changed, j.changedDay) &&
    (!q || [j.title, j.number, j.customer?.name, j.customer?.email, j.address].some((v) => v?.toLowerCase().includes(q)) || (digits.length >= 4 && /^[\d\s()+.-]+$/.test(q) && !!j.customer?.phone.includes(digits)))
  );
}

export const jobStageLabel = (c: JobColumn | null) => (c ? JOB_COLUMN_LABEL[c] : "Cancelled");
export type JobListInvoice = { id: string; number: string; state: InvoiceState };
