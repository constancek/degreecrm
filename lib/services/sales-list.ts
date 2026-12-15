// Bulldog's Sales List (DripJobs "Sales List"): every deal as a table row with filters, sorting, saved column views and
// filter presets, CSV export, archive and re-open. Nothing here messages anyone.

import { z } from "zod";
import { db } from "@/lib/db";
import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import { BUILTIN_VIEWS, NO_FILTERS, SALES_COLUMN_LABEL, isSalesColumn, parseSalesFilters, shortAge, type SalesColumn, type SalesFilters } from "@/lib/sales-list";
import { JOB_VIEWS, NO_JOB_FILTERS, isJobListColumn, parseJobFilters, type JobFilters } from "@/lib/jobs-list";
import { formatPhone } from "@/lib/phone";
import { NotFoundError, ValidationError, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { requireCompany } from "./companies";
import { dealValue, dealWhere } from "./deals";
import { easternYmd } from "./dispatch";

export const SORTS = ["status", "customer", "business", "email", "phone", "source", "deal", "stage", "amount", "changed", "age", "owner"] as const;
export type Sort = (typeof SORTS)[number];

export type SalesRow = {
  id: string;
  status: "Open" | "Scheduled" | "Won" | "Archived";
  labels: { id: string; name: string; color: string }[];
  customer: { id: string; name: string; email: string; phone: string };
  business: { id: string; name: string } | null;
  source: string;
  title: string;
  stage: string;
  amountCents: number;
  updatedAt: Date;
  createdAt: Date;
  owner: string;
};

async function rows(actor: Actor, companyId: string, f: SalesFilters, ids?: string[]): Promise<SalesRow[]> {
  requireCompany(actor, companyId);
  const today = easternYmd(new Date());
  const deals = await db.deal.findMany({
    where: { AND: [dealWhere(companyId, f, today), ids ? { id: { in: ids } } : {}] },
    include: {
      customer: { select: { id: true, name: true, email: true, phone: true, business: { select: { id: true, legalName: true, dba: true } } } },
      job: { select: { totalCents: true, status: true } },
      labels: { select: { id: true, name: true, color: true }, orderBy: { sortOrder: "asc" } },
      owner: { select: { name: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 2000,
  });
  return deals.map((d) => ({
    id: d.id,
    status: d.archivedAt ? "Archived" : d.stage === "won" ? "Won" : d.appointmentAt ? "Scheduled" : "Open",
    labels: d.labels,
    customer: { id: d.customer.id, name: d.customer.name, email: d.customer.email ?? "", phone: d.customer.phone ?? "" },
    business: d.customer.business ? { id: d.customer.business.id, name: d.customer.business.dba || d.customer.business.legalName } : null,
    source: d.source,
    title: d.title,
    stage: DEAL_STAGE_LABEL[d.stage],
    amountCents: dealValue(d),
    updatedAt: d.updatedAt,
    createdAt: d.createdAt,
    owner: d.owner?.name ?? "",
  }));
}

const sortKey: Record<Sort, (r: SalesRow) => string | number> = {
  status: (r) => r.status,
  customer: (r) => r.customer.name.toLowerCase(),
  business: (r) => r.business?.name.toLowerCase() ?? "",
  email: (r) => r.customer.email,
  phone: (r) => r.customer.phone,
  source: (r) => r.source.toLowerCase(),
  deal: (r) => r.title.toLowerCase(),
  stage: (r) => r.stage,
  amount: (r) => r.amountCents,
  changed: (r) => r.updatedAt.getTime(),
  age: (r) => -r.createdAt.getTime(),
  owner: (r) => r.owner.toLowerCase(),
};

/** One page of the list, sorted, with the totals of everything that matches. `per` 0 = all. */
export async function salesList(actor: Actor, companyId: string, f: SalesFilters, opts: { sort?: string; dir?: string; page?: number; per?: number } = {}) {
  const all = await rows(actor, companyId, f);
  const sort = (SORTS as readonly string[]).includes(opts.sort ?? "") ? (opts.sort as Sort) : null;
  if (sort) {
    const key = sortKey[sort];
    const sign = opts.dir === "desc" ? -1 : 1;
    all.sort((a, b) => {
      const x = key(a);
      const y = key(b);
      return (x < y ? -1 : x > y ? 1 : 0) * sign;
    });
  }
  const per = opts.per ?? 25;
  const pages = per ? Math.max(1, Math.ceil(all.length / per)) : 1;
  const page = Math.min(Math.max(1, opts.page ?? 1), pages);
  return {
    rows: per ? all.slice((page - 1) * per, page * per) : all,
    total: all.length,
    totalCents: all.reduce((s, r) => s + r.amountCents, 0),
    page,
    pages,
  };
}

/** CSV of the matching deals (or the ticked ones), with the columns on screen. */
export async function salesExportRows(actor: Actor, companyId: string, f: SalesFilters, columns: SalesColumn[], ids?: string[]) {
  const now = new Date();
  const list = await rows(actor, companyId, ids?.length ? { ...f, archived: true } : f, ids?.length ? ids : undefined);
  const cell: Record<SalesColumn, (r: SalesRow) => string> = {
    status: (r) => r.status,
    label: (r) => r.labels.map((l) => l.name).join("; "),
    customer: (r) => r.customer.name,
    business: (r) => r.business?.name ?? "",
    email: (r) => r.customer.email,
    phone: (r) => (r.customer.phone ? formatPhone(r.customer.phone) : ""),
    source: (r) => r.source,
    deal: (r) => r.title,
    stage: (r) => r.stage,
    amount: (r) => (r.amountCents / 100).toFixed(2),
    changed: (r) => easternYmd(r.updatedAt),
    age: (r) => shortAge(r.createdAt, now),
    owner: (r) => r.owner,
  };
  return [columns.map((c) => SALES_COLUMN_LABEL[c]), ...list.map((r) => columns.map((c) => cell[c](r)))];
}

/** Archive (off the board and the list) or re-open. */
export async function setDealsArchived(actor: Actor, companyId: string, ids: string[], archived: boolean) {
  requireCompany(actor, companyId);
  const found = await db.deal.findMany({ where: { companyId, id: { in: ids } }, select: { id: true, customerId: true, title: true } });
  if (!found.length) throw new ValidationError("Pick at least one deal");
  await db.$transaction(async (tx) => {
    await tx.deal.updateMany({ where: { id: { in: found.map((d) => d.id) } }, data: { archivedAt: archived ? new Date() : null } });
    for (const d of found) await recordActivity(tx, actor, { type: "deal_updated", dealId: d.id, customerId: d.customerId, body: archived ? "Deal archived" : "Deal re-opened" });
  });
  return found.length;
}

// ---- Saved views and filter presets (per person, per company) --------------------------------

export const VIEW_KINDS = ["sales_columns", "sales_filters", "job_columns", "job_filters"] as const;
export type ViewKind = (typeof VIEW_KINDS)[number];
const name = z.string().trim().min(1, "Name it").max(60);

export async function listSavedViews(actor: Actor, companyId: string, kind: ViewKind) {
  requireCompany(actor, companyId);
  if (actor.kind !== "user") return [];
  const saved = await db.savedView.findMany({ where: { userId: actor.id, companyId, kind }, orderBy: { name: "asc" } });
  return saved.map((v) => ({ id: v.id, name: v.name, data: v.data as Record<string, unknown> }));
}

/** Saves (or replaces, by name) a column view or a filter preset. */
export async function saveView(actor: Actor, companyId: string, kind: ViewKind, rawName: string, data: unknown) {
  requireCompany(actor, companyId);
  if (actor.kind !== "user") throw new ValidationError("Sign in first");
  const n = name.parse(rawName);
  let clean: Record<string, unknown>;
  if (kind === "sales_columns" || kind === "job_columns") {
    const job = kind === "job_columns";
    const cols = (Array.isArray((data as { columns?: unknown })?.columns) ? (data as { columns: unknown[] }).columns : []).map(String).filter(job ? isJobListColumn : isSalesColumn);
    if (!cols.length) throw new ValidationError("Show at least one column");
    if ((job ? JOB_VIEWS : BUILTIN_VIEWS).some((b) => b.name.toLowerCase() === n.toLowerCase())) throw new ValidationError(`"${n}" is a built-in view: pick another name`);
    clean = { columns: [...new Set(cols)] };
  } else {
    const f = kind === "job_filters" ? parseJobFilters((data ?? {}) as Record<string, unknown>) : parseSalesFilters(Object.fromEntries(Object.entries((data ?? {}) as Record<string, unknown>).map(([k, v]) => [k, typeof v === "boolean" ? (v ? "1" : "") : String(v ?? "")])));
    if (JSON.stringify(f) === JSON.stringify(kind === "job_filters" ? NO_JOB_FILTERS : NO_FILTERS)) throw new ValidationError("Pick some filters first");
    if (n.toLowerCase() === "default") throw new ValidationError(`"Default" is the built-in preset: pick another name`);
    clean = f;
  }
  return db.savedView.upsert({
    where: { userId_companyId_kind_name: { userId: actor.id, companyId, kind, name: n } },
    create: { userId: actor.id, companyId, kind, name: n, data: clean as object },
    update: { data: clean as object },
  });
}

export async function deleteSavedView(actor: Actor, id: string) {
  const v = await db.savedView.findUnique({ where: { id } });
  if (!v || actor.kind !== "user" || v.userId !== actor.id) throw new NotFoundError("Not found");
  await db.savedView.delete({ where: { id } });
}

/** Lead sources to filter by: those on deals, plus the company's list from Settings. */
export async function dealSources(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const [used, named] = await Promise.all([
    db.deal.findMany({ where: { companyId, source: { not: "" } }, distinct: ["source"], select: { source: true }, take: 300 }),
    db.leadSourceName.findMany({ where: { companyId, active: true }, select: { name: true } }),
  ]);
  return [...new Set([...used.map((u) => u.source), ...named.map((n) => n.name)])].sort((a, b) => a.localeCompare(b));
}

/** The Jobs Pipeline's and Jobs List's filters: a saved preset (`?preset=<id>`) when picked, else what's in the address. */
export function jobFiltersFrom(sp: Record<string, string | string[] | undefined>, presets: { id: string; data: Record<string, unknown> }[]): { filters: JobFilters; preset: string } {
  const picked = presets.find((p) => p.id === sp.preset);
  return { filters: parseJobFilters(picked?.data ?? sp), preset: picked?.id ?? "" };
}

/** The filters a page uses: a saved preset (`?preset=<id>`) when picked, else what's in the address. */
export function filtersFrom(sp: Record<string, string | string[] | undefined>, presets: { id: string; data: Record<string, unknown> }[]): { filters: SalesFilters; preset: string } {
  const picked = presets.find((p) => p.id === sp.preset);
  if (picked) return { filters: parseSalesFilters(Object.fromEntries(Object.entries(picked.data).map(([k, v]) => [k, typeof v === "boolean" ? (v ? "1" : "") : String(v ?? "")]))), preset: picked.id };
  return { filters: parseSalesFilters(sp), preset: "" };
}
