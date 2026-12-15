// Bulldog's Sales List and pipeline filters (DripJobs layout). Pure: pages, client parts and services share it.

export const SALES_COLUMNS = [
  ["status", "Status"],
  ["label", "Label"],
  ["customer", "Customer name"],
  ["business", "Business"],
  ["email", "Email"],
  ["phone", "Phone number"],
  ["source", "Lead source"],
  ["deal", "Deal name"],
  ["stage", "Deal stage"],
  ["amount", "Deal amount"],
  ["changed", "Last change"],
  ["age", "Deal age"],
  ["owner", "Salesperson"],
] as const;
export type SalesColumn = (typeof SALES_COLUMNS)[number][0];
export const SALES_COLUMN_LABEL = Object.fromEntries(SALES_COLUMNS) as Record<SalesColumn, string>;
const ALL = SALES_COLUMNS.map(([k]) => k);
export const isSalesColumn = (v: string): v is SalesColumn => (ALL as string[]).includes(v);

/** Built-in views; people save their own next to these. */
export const BUILTIN_VIEWS: { id: string; name: string; columns: SalesColumn[] }[] = [
  { id: "default", name: "Default", columns: ALL },
  { id: "sales", name: "Sales", columns: ["status", "customer", "source", "deal", "stage", "amount", "changed", "owner"] },
  { id: "minimal", name: "Minimal", columns: ["customer", "deal", "stage", "amount"] },
];

/** Columns from `?cols=a,b,c` (kept in that order), else the view's. */
export function pickColumns(cols: string | undefined, fallback: SalesColumn[] = ALL): SalesColumn[] {
  const picked = (cols ?? "").split(",").filter(isSalesColumn);
  return picked.length ? [...new Set(picked)] : fallback;
}

export const DATE_RANGES = [
  ["", "Anytime"],
  ["today", "Today"],
  ["yesterday", "Yesterday"],
  ["this_week", "This week"],
  ["last_7", "Last 7 days"],
  ["this_month", "This month"],
  ["last_30", "Last 30 days"],
  ["last_90", "Last 90 days"],
  ["last_quarter", "Last quarter"],
  ["last_6_months", "Last 6 months"],
  ["last_year", "Last year"],
  ["this_year", "This year"],
] as const;
export type DateRange = Exclude<(typeof DATE_RANGES)[number][0], "">;
const isRange = (v: string): v is DateRange => DATE_RANGES.some(([k]) => k && k === v);

function shift(ymd: string, days: number) {
  const d = new Date(`${ymd}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
function monthsBack(ymd: string, n: number) {
  const [y, m, d] = ymd.split("-").map(Number) as [number, number, number];
  const t = new Date(Date.UTC(y, m - 1 - n, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate();
  return `${t.toISOString().slice(0, 8)}${String(Math.min(d, last)).padStart(2, "0")}`;
}

/**
 * First and last Eastern day (inclusive) of a range, counted from `today`. Weeks start on Sunday; "Last quarter" and
 * "Last year" are the previous calendar quarter / year.
 */
export function rangeDays(range: DateRange, today: string): { from: string; to: string } {
  const [y, m] = today.split("-").map(Number) as [number, number];
  switch (range) {
    case "today":
      return { from: today, to: today };
    case "yesterday":
      return { from: shift(today, -1), to: shift(today, -1) };
    case "this_week":
      return { from: shift(today, -new Date(`${today}T12:00:00Z`).getUTCDay()), to: today };
    case "last_7":
      return { from: shift(today, -6), to: today };
    case "this_month":
      return { from: `${today.slice(0, 8)}01`, to: today };
    case "last_30":
      return { from: shift(today, -29), to: today };
    case "last_90":
      return { from: shift(today, -89), to: today };
    case "last_quarter": {
      const q = Math.floor((m - 1) / 3); // 0..3, this quarter
      const qy = q === 0 ? y - 1 : y;
      const startMonth = q === 0 ? 10 : (q - 1) * 3 + 1;
      const end = new Date(Date.UTC(qy, startMonth - 1 + 3, 0)).toISOString().slice(0, 10);
      return { from: `${qy}-${String(startMonth).padStart(2, "0")}-01`, to: end };
    }
    case "last_6_months":
      return { from: monthsBack(today, 6), to: today };
    case "last_year":
      return { from: `${y - 1}-01-01`, to: `${y - 1}-12-31` };
    case "this_year":
      return { from: `${y}-01-01`, to: today };
  }
}

export type SalesFilters = {
  q: string;
  owner: string;
  label: string;
  stage: string;
  source: string;
  created: DateRange | "";
  changed: DateRange | "";
  archived: boolean;
};
export const NO_FILTERS: SalesFilters = { q: "", owner: "", label: "", stage: "", source: "", created: "", changed: "", archived: false };

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => String((Array.isArray(v) ? v[0] : v) ?? "").trim().slice(0, 200);

export function parseSalesFilters(sp: Params): SalesFilters {
  const created = one(sp.created);
  const changed = one(sp.changed);
  return {
    q: one(sp.q),
    owner: one(sp.owner),
    label: one(sp.label),
    stage: one(sp.stage),
    source: one(sp.source),
    created: isRange(created) ? created : "",
    changed: isRange(changed) ? changed : "",
    archived: one(sp.archived) === "1",
  };
}

/** Filters as a query string (only what's set). */
export function filtersQuery(f: SalesFilters): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) {
    if (k === "archived") {
      if (v) out.set(k, "1");
    } else if (v) out.set(k, String(v));
  }
  return out.toString();
}

/** "3d", "2mo", "1y": how long ago, DripJobs style. */
export function shortAge(from: Date, now: Date): string {
  const days = Math.max(0, Math.floor((now.getTime() - from.getTime()) / 86_400_000));
  if (days < 1) return "today";
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
}
