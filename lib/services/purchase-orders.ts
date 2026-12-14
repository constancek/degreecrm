// Purchase orders: what each job needs, where it goes, whether it's here, whether it's paid.
// Internal only (owner's decision 2026-12-10): nothing here is ever sent to a vendor.

import { z } from "zod";
import { db } from "@/lib/db";
import { lineTotalCents } from "@/lib/money";
import { ITEM_STATUSES, OPEN_ITEM_STATUSES, PO_STATUSES, PO_STATUS_LABEL } from "@/lib/job-labels";
import type { Prisma } from "@/generated/prisma/client";
import type { PoItemStatus, PoStatus } from "@/generated/prisma/enums";
import { NotFoundError, ValidationError, canWorkIn, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { nextNumber, requireCompany } from "./companies";
import { easternYmd } from "./dispatch";

const jobRef = {
  select: {
    id: true,
    title: true,
    number: true,
    companyId: true,
    status: true,
    property: { select: { street: true, city: true } },
    customer: { select: { name: true } },
    lead: { select: { customer: { select: { name: true } } } },
  },
} satisfies Prisma.JobDefaultArgs;
type JobRef = Prisma.JobGetPayload<typeof jobRef>;

/** How a job reads in lists: remodel jobs by name, service jobs by customer. */
export function jobLabel(job: Pick<JobRef, "title" | "lead">): string {
  return job.lead ? `${job.lead.customer.name}: ${job.title}` : job.title;
}

type Totals = { status: PoStatus; taxCents: number; deliveryCents: number; items: { qty: number; unitCents: number; status: PoItemStatus }[] };
/** Lines + tax + delivery. Returned lines and cancelled POs count as zero. */
export function poTotalCents(po: Totals): number {
  if (po.status === "cancelled") return 0;
  return po.items.filter((i) => i.status !== "returned").reduce((s, i) => s + lineTotalCents(i), 0) + po.taxCents + po.deliveryCents;
}

/** Once ordered, the PO's status follows its lines. Drafts and cancelled POs keep the status picked by hand. */
export function derivePoStatus(picked: PoStatus, items: { status: PoItemStatus }[]): PoStatus {
  if (picked === "draft" || picked === "cancelled" || !items.length) return picked;
  const live = items.filter((i) => i.status !== "returned");
  const here = live.filter((i) => i.status === "received" || i.status === "installed").length;
  if (live.length && here === live.length) return "received";
  return here > 0 ? "partial" : "ordered";
}

export type PoFilter = "open" | "unpaid" | "all" | PoStatus;

export async function listPurchaseOrders(actor: Actor, opts: { companyId: string; filter?: PoFilter; q?: string; jobId?: string }) {
  requireCompany(actor, opts.companyId);
  const filter = opts.filter ?? "open";
  const q = opts.q?.trim();
  const has = (s: string) => ({ contains: s, mode: "insensitive" as const });
  const rows = await db.purchaseOrder.findMany({
    where: {
      companyId: opts.companyId,
      ...(opts.jobId ? { jobId: opts.jobId } : {}),
      ...(filter === "open"
        ? { status: { in: ["draft", "ordered", "partial"] } }
        : filter === "unpaid"
          ? { paid: false, status: { not: "cancelled" } }
          : filter === "all"
            ? {}
            : { status: filter }),
      ...(q
        ? {
            OR: [
              { number: has(q) },
              { vendor: has(q) },
              { vendorRef: has(q) },
              { job: { title: has(q) } },
              { job: { number: has(q) } },
              { job: { lead: { customer: { name: has(q) } } } },
              { items: { some: { description: has(q) } } },
            ],
          }
        : {}),
    },
    include: { items: { orderBy: { sortOrder: "asc" } }, job: jobRef },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  const today = easternYmd(new Date());
  return rows.map((po) => ({
    ...po,
    totalCents: poTotalCents(po),
    openItems: po.status === "cancelled" ? 0 : po.items.filter((i) => OPEN_ITEM_STATUSES.includes(i.status)).length,
    late: Boolean(po.expectedOn && po.expectedOn < today && (po.status === "ordered" || po.status === "partial")),
  }));
}
export type PoRow = Awaited<ReturnType<typeof listPurchaseOrders>>[number];

/** Materials money and what's still missing for one job. */
export function summarizePos(pos: PoRow[]) {
  const live = pos.filter((p) => p.status !== "cancelled");
  const committedCents = live.reduce((s, p) => s + p.totalCents, 0);
  const paidCents = live.filter((p) => p.paid).reduce((s, p) => s + p.totalCents, 0);
  const rank: Partial<Record<PoItemStatus, number>> = { needed: 0, backordered: 1, ordered: 2 };
  const openItems = live
    .flatMap((p) => p.items.filter((i) => OPEN_ITEM_STATUSES.includes(i.status)).map((i) => ({ ...i, poId: p.id, poNumber: p.number, vendor: p.vendor })))
    .sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9));
  return { committedCents, paidCents, unpaidCents: committedCents - paidCents, openItems };
}

async function load(actor: Actor, id: string) {
  const po = await db.purchaseOrder.findUnique({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } }, job: jobRef } });
  // Same answer whether it doesn't exist or belongs to a company they can't see.
  if (!po || !canWorkIn(actor, po.companyId)) throw new NotFoundError("Purchase order not found");
  return po;
}
export const getPurchaseOrder = load;

/** Vendor names already used by this company, for the suggestions list. */
export async function vendorNames(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const rows = await db.purchaseOrder.findMany({ where: { companyId, vendor: { not: "" } }, distinct: ["vendor"], select: { vendor: true }, orderBy: { vendor: "asc" }, take: 200 });
  return rows.map((r) => r.vendor);
}

/** Jobs a new PO can go on. */
export async function openJobsFor(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const jobs = await db.job.findMany({
    where: { companyId, status: { notIn: ["completed", "invoiced", "paid", "cancelled"] } },
    ...jobRef,
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return jobs.map((j) => ({ id: j.id, label: jobLabel(j), detail: j.number ?? j.property?.street ?? "" }));
}

export async function createPurchaseOrder(actor: Actor, jobId: string) {
  const job = await db.job.findUnique({ where: { id: jobId } });
  if (!job || !canWorkIn(actor, job.companyId)) throw new NotFoundError("Job not found");
  return db.$transaction(async (tx) => {
    const number = `PO-${await nextNumber(tx, "po")}`;
    const po = await tx.purchaseOrder.create({
      data: { companyId: job.companyId, jobId, number, createdByName: actor.kind === "user" ? actor.name : actor.label },
    });
    await recordActivity(tx, actor, { type: "po_created", jobId, body: `Purchase order ${number} created` });
    return po;
  });
}

const ymd = z
  .string()
  .trim()
  .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Dates must be YYYY-MM-DD")
  .transform((v) => v || null);
const cents = z.number().int().min(0, "Amounts can't be negative").max(1_000_000_000, "That amount is too large");

const poInput = z.object({
  vendor: z.string().trim().max(160),
  status: z.enum(PO_STATUSES),
  orderedOn: ymd,
  expectedOn: ymd,
  receivedOn: ymd,
  taxCents: cents,
  deliveryCents: cents,
  paid: z.boolean(),
  paidOn: ymd,
  paidMethod: z.string().trim().max(40),
  vendorRef: z.string().trim().max(80),
  notes: z.string().trim().max(4000),
  items: z
    .array(
      z.object({
        description: z.string().trim().max(300),
        location: z.string().trim().max(120),
        qty: z.number().min(0, "Quantity can't be negative").max(1_000_000),
        unit: z.string().trim().max(20),
        unitCents: cents,
        status: z.enum(ITEM_STATUSES),
      }),
    )
    .max(300, "A PO can have up to 300 lines"),
});
export type PoInput = z.input<typeof poInput>;

/**
 * Saves the header and every line together. `openedAt` is the updatedAt the editor loaded: if someone else
 * saved since, nothing is written (otherwise the second save would silently wipe out the first).
 */
export async function savePurchaseOrder(actor: Actor, id: string, raw: PoInput, openedAt: Date) {
  const input = poInput.parse(raw);
  const po = await load(actor, id);
  const unnamed = input.items.find((i) => !i.description && i.unitCents > 0);
  if (unnamed) throw new ValidationError("One line has a price but no item name");
  const items = input.items.filter((i) => i.description);
  const status = derivePoStatus(input.status, items);
  const today = easternYmd(new Date());
  return db.$transaction(async (tx) => {
    const res = await tx.purchaseOrder.updateMany({
      where: { id, updatedAt: openedAt },
      data: {
        vendor: input.vendor,
        status,
        orderedOn: input.orderedOn,
        expectedOn: input.expectedOn,
        receivedOn: input.receivedOn ?? (status === "received" ? today : null),
        taxCents: input.taxCents,
        deliveryCents: input.deliveryCents,
        paid: input.paid,
        paidOn: input.paid ? (input.paidOn ?? today) : null,
        paidMethod: input.paid ? input.paidMethod : "",
        vendorRef: input.vendorRef,
        notes: input.notes,
      },
    });
    if (res.count === 0) throw new ValidationError("Someone else changed this PO while you had it open. Reload the page to see their changes.");
    await tx.purchaseOrderItem.deleteMany({ where: { purchaseOrderId: id } });
    await tx.purchaseOrderItem.createMany({ data: items.map((i, sortOrder) => ({ ...i, unit: i.unit || "ea", purchaseOrderId: id, sortOrder })) });
    const parts = [status !== po.status && PO_STATUS_LABEL[status].toLowerCase(), input.paid !== po.paid && (input.paid ? "paid" : "marked unpaid")].filter(Boolean);
    await recordActivity(tx, actor, { type: "po_saved", jobId: po.jobId, body: `${po.number} updated${parts.length ? `: ${parts.join(", ")}` : ""}` });
    return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { items: { orderBy: { sortOrder: "asc" } } } });
  });
}

export async function deletePurchaseOrder(actor: Actor, id: string) {
  const po = await load(actor, id);
  await db.$transaction(async (tx) => {
    await tx.purchaseOrder.delete({ where: { id } });
    await recordActivity(tx, actor, { type: "po_deleted", jobId: po.jobId, body: `${po.number} deleted${po.vendor ? ` (${po.vendor})` : ""}` });
  });
  return { jobId: po.jobId };
}

export type VendorRow = { name: string; orders: number; openOrders: number; materialsCents: number; unpaidCents: number; otherCostsCents: number; lastOn: string };

/**
 * Money by vendor for one company: purchase orders (cancelled ones skipped) and other job costs that name a vendor.
 * Vendors are the names typed on those records, matched ignoring case and spaces at the ends; most spent first.
 */
export async function vendorSummary(actor: Actor, companyId: string): Promise<VendorRow[]> {
  requireCompany(actor, companyId);
  const [pos, costs] = await Promise.all([
    db.purchaseOrder.findMany({ where: { companyId, vendor: { not: "" }, status: { not: "cancelled" } }, include: { items: true }, orderBy: { createdAt: "asc" } }),
    db.jobExpense.findMany({ where: { companyId, vendor: { not: "" } }, orderBy: { createdAt: "asc" } }),
  ]);
  const map = new Map<string, VendorRow>();
  const row = (name: string) => {
    const key = name.trim().toLowerCase();
    let r = map.get(key);
    if (!r) map.set(key, (r = { name: name.trim(), orders: 0, openOrders: 0, materialsCents: 0, unpaidCents: 0, otherCostsCents: 0, lastOn: "" }));
    else r.name = name.trim(); // latest spelling wins
    return r;
  };
  for (const po of pos) {
    const r = row(po.vendor);
    const total = poTotalCents(po);
    r.orders++;
    if (po.status === "draft" || po.status === "ordered" || po.status === "partial") r.openOrders++;
    r.materialsCents += total;
    if (!po.paid) r.unpaidCents += total;
    const on = po.orderedOn ?? easternYmd(po.createdAt);
    if (on > r.lastOn) r.lastOn = on;
  }
  for (const c of costs) {
    const r = row(c.vendor);
    r.otherCostsCents += c.amountCents;
    if (c.date > r.lastOn) r.lastOn = c.date;
  }
  return [...map.values()].sort((a, b) => b.materialsCents + b.otherCostsCents - (a.materialsCents + a.otherCostsCents) || a.name.localeCompare(b.name));
}
