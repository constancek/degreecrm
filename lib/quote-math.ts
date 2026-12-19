// Bulldog proposal totals. Pure (no database), so the builder, the customer's page, the PDF and the
// signature fingerprint all add up the same way.

import { lineTotalCents } from "./money";

export type QuoteMathItem = { id: string; packageId: string | null; qty: number; unitCents: number; taxable: boolean; optional: boolean; textOnly: boolean };
/** A payment after the deposit: a percent of the total, or a fixed amount (cents set, percentBps 0). */
export type QuoteMilestoneMath = { label: string; percentBps: number; cents?: number | null };

/** Line measurements, as in DripJobs (shown in the builder and printed with the line). */
export const MEASUREMENTS = { length: "Length", width: "Width", height: "Height", rise: "Rise", run: "Run" } as const;
export type Measurements = Partial<Record<keyof typeof MEASUREMENTS, number>>;
export function measurementsOf(raw: unknown): Measurements {
  const out: Measurements = {};
  if (!raw || typeof raw !== "object") return out;
  for (const k of Object.keys(MEASUREMENTS) as (keyof typeof MEASUREMENTS)[]) {
    const v = (raw as Record<string, unknown>)[k];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = v;
  }
  return out;
}
/** The line calculator, as in DripJobs: what each way of measuring asks for, and the quantity it gives. */
export const CALCULATORS = {
  area: { label: "Area", fields: ["length", "width"] },
  volume: { label: "Volume", fields: ["length", "width", "height"] },
  pitch: { label: "Pitch ratio", fields: ["rise", "run"] },
} as const satisfies Record<string, { label: string; fields: readonly (keyof typeof MEASUREMENTS)[] }>;
export type Calculator = keyof typeof CALCULATORS;
/** Area and volume multiply; pitch is the length of the slope. Null until every measurement is filled in. */
export function calculatedQty(kind: Calculator, m: Measurements): number | null {
  const v = CALCULATORS[kind].fields.map((f) => m[f] ?? 0);
  if (v.some((n) => !(n > 0))) return null;
  const n = kind === "pitch" ? Math.hypot(...v) : v.reduce((a, b) => a * b, 1);
  return Math.round(n * 100) / 100;
}
/** Which calculator a saved line was measured with. */
export const calculatorOf = (m: Measurements): Calculator => (m.rise || m.run ? "pitch" : m.height ? "volume" : "area");
export const measurementsText = (m: Measurements) =>
  (Object.keys(MEASUREMENTS) as (keyof typeof MEASUREMENTS)[])
    .filter((k) => m[k])
    .map((k) => `${MEASUREMENTS[k]} ${m[k]}`)
    .join(" · ");
export const ITEM_KINDS = { service: "Service", product: "Product" } as const;
export type QuoteMathPackage = { id: string; priceCents: number | null; taxManual: boolean };
export type QuoteMathInput = {
  taxRateBps: number;
  depositBps: number;
  /// A fixed deposit (cents); wins over depositBps when set.
  depositCents?: number | null;
  discountCents: number;
  /// Percent off the subtotal (basis points); wins over discountCents when above 0.
  discountBps?: number;
  items: QuoteMathItem[];
  packages: QuoteMathPackage[];
  milestones: QuoteMilestoneMath[];
};
export type QuoteChoice = { packageId?: string | null; optionIds?: string[] };

export const QUOTE_STATUS_LABEL = { draft: "Draft", sent: "Pending", accepted: "Approved", rejected: "Rejected", archived: "Archived" } as const;
export const QUOTE_STATUS_TONE = {
  draft: "bg-gray-100 text-gray-700",
  sent: "bg-amber-100 text-amber-800",
  accepted: "bg-emerald-100 text-emerald-800",
  rejected: "bg-red-100 text-red-800",
  archived: "bg-gray-200 text-gray-600",
} as const;

export const itemCents = (i: Pick<QuoteMathItem, "qty" | "unitCents" | "textOnly">) => (i.textOnly ? 0 : lineTotalCents(i));

/** Which package counts: the chosen one if it exists, else the first. Null when there are no packages. */
export function packageOf(q: Pick<QuoteMathInput, "packages">, packageId?: string | null) {
  return q.packages.find((p) => p.id === packageId) ?? q.packages[0] ?? null;
}

/** Items that come with this choice (not optional): the ones in no package, plus the chosen package's. */
export function includedItems<T extends QuoteMathItem>(items: T[], packageId: string | null) {
  return items.filter((i) => !i.optional && (i.packageId === null || i.packageId === packageId));
}

/** Optional add-ons the customer can tick with this package. */
export function optionalItems<T extends QuoteMathItem>(items: T[], packageId: string | null) {
  return items.filter((i) => i.optional && !i.textOnly && (i.packageId === null || i.packageId === packageId));
}

export function quoteTotals(q: QuoteMathInput, choice: QuoteChoice = {}) {
  const pkg = packageOf(q, choice.packageId);
  const pkgId = pkg?.id ?? null;
  let subtotal = 0;
  let taxable = 0;
  for (const i of includedItems(q.items, pkgId)) {
    // A package with a typed price replaces the sum of its own lines.
    if (pkg && i.packageId === pkg.id && pkg.priceCents !== null) continue;
    const c = itemCents(i);
    subtotal += c;
    if (i.taxable) taxable += c;
  }
  if (pkg && pkg.priceCents !== null) {
    subtotal += pkg.priceCents;
    if (pkg.taxManual) taxable += pkg.priceCents;
  }
  const chosen = new Set(choice.optionIds ?? []);
  let optionsCents = 0;
  for (const i of optionalItems(q.items, pkgId)) {
    if (!chosen.has(i.id)) continue;
    const c = itemCents(i);
    subtotal += c;
    optionsCents += c;
    if (i.taxable) taxable += c;
  }
  const asked = (q.discountBps ?? 0) > 0 ? Math.round((Math.max(subtotal, 0) * Math.min(q.discountBps!, 10_000)) / 10_000) : q.discountCents;
  const discount = Math.min(Math.max(asked, 0), Math.max(subtotal, 0));
  // The discount lowers the taxed part in proportion.
  const taxBase = subtotal > 0 ? (Math.max(taxable, 0) * (subtotal - discount)) / subtotal : 0;
  const tax = Math.round((taxBase * q.taxRateBps) / 10_000);
  const total = subtotal - discount + tax;
  // A fixed deposit or payment never asks for more than what is left.
  const fixed = q.depositCents !== null && q.depositCents !== undefined;
  const deposit = fixed ? Math.min(Math.max(q.depositCents!, 0), Math.max(total, 0)) : Math.round((total * q.depositBps) / 10_000);
  const share = (c: number) => (total > 0 ? Math.round((c * 10_000) / total) : 0);
  let left = total - deposit;
  const schedule: { label: string; percentBps: number; cents: number }[] = [{ label: "Deposit", percentBps: fixed ? share(deposit) : q.depositBps, cents: deposit }];
  for (const m of q.milestones) {
    const isFixed = m.cents !== null && m.cents !== undefined;
    const cents = Math.max(0, Math.min(isFixed ? m.cents! : Math.round((total * m.percentBps) / 10_000), left));
    left -= cents;
    schedule.push({ label: m.label, percentBps: isFixed ? share(cents) : m.percentBps, cents });
  }
  schedule.push({ label: "Remaining balance", percentBps: Math.max(0, 10_000 - schedule.reduce((s, x) => s + x.percentBps, 0)), cents: left });
  return { packageId: pkgId, subtotalCents: subtotal, optionsCents, discountCents: discount, taxCents: tax, totalCents: total, depositCents: deposit, balanceCents: total - deposit, schedule, optionIds: [...chosen].filter((id) => optionalItems(q.items, pkgId).some((i) => i.id === id)) };
}
export type QuoteTotals = ReturnType<typeof quoteTotals>;

export const formatPct = (bps: number) => `${(bps / 100).toFixed(bps % 100 ? 2 : 0)}%`;

export type ClientFile = { id: string; name: string; contentType: string };

/** What the customer's page (and the office's preview) is drawn from. Plain data, safe to send to the browser. */
export type ClientQuote = {
  number: string;
  title: string;
  status: "draft" | "sent" | "accepted" | "rejected" | "archived";
  expired: boolean;
  date: string;
  expiresOn: string | null;
  company: { name: string; phone: string; color: string; payInstructions: string; address?: string };
  /** Where the job is (an approved proposal shows Scheduled, In progress…). */
  jobStatus?: string;
  customer: { name: string; email: string; phone: string };
  /** The customer's change requests, newest first (DripJobs' note at the top + "See Your Change Requests"). */
  changeRequests?: { id: string; request: string; status: string; reply: string; at: string }[];
  address: string;
  taxRateBps: number;
  depositBps: number;
  depositCents: number | null;
  discountCents: number;
  discountBps: number;
  discountLabel: string;
  flags: { showSchedule: boolean; showSchedulePct: boolean; quantityOnly: boolean; hideTotal: boolean; hideTopDeposit: boolean; hideBottomDeposit: boolean; allowReject: boolean; allowChanges: boolean; countersign: boolean };
  packages: { id: string; name: string; description: string; priceCents: number | null; taxManual: boolean; hideNotIncluded: boolean; recommended?: boolean }[];
  /** `files` = the attachments shown with the line. */
  items: (QuoteMathItem & { name: string; description: string; unit: string; kind: string; measurements: Measurements; files: ClientFile[] })[];
  sections: { id: string; title: string; body: string }[];
  milestones: QuoteMilestoneMath[];
  clientNote: string;
  terms: string;
  files: ClientFile[];
  accepted: { packageId: string | null; optionIds: string[]; signerName: string; method: string; at: string; hasImage: boolean } | null;
  rejected: { at: string; reason: string } | null;
  /** The company's countersignature (when the proposal asks for one): who, and when they signed (null = not yet). */
  countersign: { name: string; at: string | null } | null;
  videoUrl: string;
};

// ---------- change orders ----------

export const CHANGE_ORDER_STATUS_LABEL = { draft: "Pending", sent: "Sent", accepted: "Accepted", cancelled: "Cancelled" } as const;
export const CHANGE_ORDER_STATUS_TONE = {
  draft: "bg-gray-100 text-gray-700",
  sent: "bg-amber-100 text-amber-800",
  accepted: "bg-emerald-100 text-emerald-800",
  cancelled: "bg-gray-200 text-gray-600",
} as const;

export type ChangeOrderMathItem = { qty: number; unitCents: number; taxable: boolean };

/** A change order's money: its lines (credits are negative) plus tax on the taxable part. */
export function changeOrderTotals(items: ChangeOrderMathItem[], taxRateBps: number) {
  let subtotal = 0;
  let taxable = 0;
  for (const i of items) {
    const c = lineTotalCents(i);
    subtotal += c;
    if (i.taxable) taxable += c;
  }
  const tax = Math.round((taxable * taxRateBps) / 10_000);
  return { subtotalCents: subtotal, taxCents: tax, totalCents: subtotal + tax };
}

/** What the customer's change-order page is drawn from. */
export type ClientChangeOrder = {
  number: string;
  title: string;
  status: "draft" | "sent" | "accepted" | "cancelled";
  date: string;
  note: string;
  company: { name: string; phone: string; color: string };
  customer: { name: string; email: string };
  address: string;
  proposal: { number: string; title: string };
  taxRateBps: number;
  items: { id: string; name: string; description: string; qty: number; unit: string; unitCents: number; taxable: boolean }[];
  totals: ReturnType<typeof changeOrderTotals>;
  /** The approved proposal plus change orders approved before this one. */
  contractBeforeCents: number;
  accepted: { signerName: string; method: string; at: string; hasImage: boolean } | null;
};
