// Bulldog proposals (DripJobs-style): the builder, sending, and the customer's approval by private link.
// A proposal belongs to a remodel job in Estimating. Nothing here charges a card or texts anyone unless the
// office presses "Text link"; approving makes the job Scheduled, wins its deal and drafts the deposit invoice.

import { noteCardMoved } from "./automations";
import { createHash } from "node:crypto";
import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { clientUrl } from "@/lib/env";
import { getBlobStore } from "@/lib/integrations/blob";
import { blockedReason, sendEmailAs, sendTextAs, textClientFor } from "./messaging";
import { proposalPageOf, videoEmbedUrl } from "@/lib/company-look";
import { formatCents } from "@/lib/money";
import { normalizeEmail } from "@/lib/phone";
import { formatPct, itemCents, measurementsOf, quoteTotals, type ClientQuote } from "@/lib/quote-math";
import type { Prisma } from "@/generated/prisma/client";
import { ForbiddenError, NotFoundError, SYSTEM, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { catalogCategoryValue } from "./catalog";
import { nextNumber, requireCompany } from "./companies";
import { checkServiceable, getCustomer } from "./customers";
import { easternYmd } from "./dispatch";
import { findOrCreateCustomer, findOrCreateProperty } from "./leads";
import { dripJobMoved } from "./drips";

const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);
const cents = z.number().int().min(0, "Amounts can't be negative").max(2_000_000_000, "That amount is too large");
const bps = (what: string) => z.number().int().min(0, `${what} can't be negative`).max(10_000, `${what} can't be over 100%`);
const isDate = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
const today = () => easternYmd(new Date());
const plusDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export const quoteLink = (token: string) => `${clientUrl()}/q/${token}`;

const include = {
  items: { orderBy: { sortOrder: "asc" } },
  packages: { orderBy: { sortOrder: "asc" } },
  sections: { orderBy: { sortOrder: "asc" } },
  milestones: { orderBy: { sortOrder: "asc" } },
  files: { orderBy: { createdAt: "asc" } },
  company: true,
  property: true,
  job: { include: { customer: true, property: true, deal: { select: { id: true, title: true, stage: true } } } },
} satisfies Prisma.QuoteInclude;
type Loaded = Prisma.QuoteGetPayload<{ include: typeof include }>;

function view(q: Loaded) {
  const totals = quoteTotals(q, q.status === "accepted" ? { packageId: q.acceptedPackageId, optionIds: q.acceptedOptionIds } : {});
  const expired = q.status === "sent" && Boolean(q.expiresOn && q.expiresOn < today());
  // The terms that apply: its own, or (a draft without its own) today's terms from Settings, or what it was sent with.
  const effectiveTerms = q.customTerms || q.status !== "draft" ? q.terms : q.company.quoteTerms;
  // The job address for this proposal: its own when the office picked one, else the job's.
  const site = q.property ?? q.job.property;
  return { ...q, totals, expired, effectiveTerms, site, link: quoteLink(q.token), editable: q.status === "draft" || q.status === "sent" };
}
export type QuoteView = ReturnType<typeof view>;

const fileForClient = (f: { id: string; name: string; contentType: string }) => ({ id: f.id, name: f.name, contentType: f.contentType });

/** The customer-facing data (no internal notes, no crew notes, only shared files). */
export function clientQuote(q: QuoteView, opts: { preview?: boolean } = {}): ClientQuote {
  const c = q.job.customer;
  const p = q.site;
  return {
    number: q.number,
    title: q.displayName || q.job.title,
    status: q.status,
    expired: q.expired,
    date: easternYmd(q.sentAt ?? q.createdAt),
    expiresOn: q.expiresOn,
    company: { name: q.company.name, phone: q.company.phone, color: q.company.color, payInstructions: q.company.payInstructions, address: q.company.address },
    jobStatus: q.job.status,
    customer: { name: c?.name ?? "", email: c?.email ?? "", phone: c?.phone ?? "" },
    address: p ? [p.street, p.unit, p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "",
    taxRateBps: q.taxRateBps,
    depositBps: q.depositBps,
    depositCents: q.depositCents,
    discountCents: q.discountCents,
    discountBps: q.discountBps,
    discountLabel: q.discountLabel,
    flags: { showSchedule: q.showSchedule, showSchedulePct: q.showSchedulePct, quantityOnly: q.quantityOnly, hideTotal: q.hideTotal, hideTopDeposit: q.hideTopDeposit, hideBottomDeposit: q.hideBottomDeposit, allowReject: q.allowReject, allowChanges: q.allowChanges, countersign: q.countersign },
    packages: q.packages.map((x) => ({ id: x.id, name: x.name, description: x.description, priceCents: x.priceCents, taxManual: x.taxManual, hideNotIncluded: x.hideNotIncluded, recommended: x.recommended })),
    items: q.items.map((i) => ({ id: i.id, packageId: i.packageId, name: i.name, description: i.description, qty: i.qty, unit: i.unit, unitCents: i.unitCents, taxable: i.taxable, optional: i.optional, textOnly: i.textOnly, kind: i.kind, measurements: measurementsOf(i.measurements), files: q.files.filter((f) => i.fileIds.includes(f.id)).map(fileForClient) })),
    sections: q.sections.map((x) => ({ id: x.id, title: x.title, body: x.body })),
    milestones: q.milestones.map((m) => ({ label: m.label, percentBps: m.percentBps, cents: m.cents })),
    clientNote: q.clientNote,
    // A draft shows today's terms from Settings (what sending would copy on), unless it has its own.
    terms: q.customTerms ? q.terms : q.status === "draft" || opts.preview && !q.terms ? q.company.quoteTerms : q.terms,
    files: q.files.filter((f) => f.shared).map(fileForClient),
    accepted: q.status === "accepted" && q.acceptedAt ? { packageId: q.acceptedPackageId, optionIds: q.acceptedOptionIds, signerName: q.signerName ?? "", method: q.signatureMethod ?? "", at: q.acceptedAt.toISOString(), hasImage: Boolean(q.signatureImagePath) } : null,
    rejected: q.status === "rejected" && q.rejectedAt ? { at: q.rejectedAt.toISOString(), reason: q.rejectReason } : null,
    countersign: q.countersign ? { name: q.countersignName, at: q.countersignedAt?.toISOString() ?? null } : null,
    videoUrl: q.videoUrl,
  };
}

/** The company's countersignature on an approved proposal: the chosen person, or anyone in the office when none is chosen. */
export async function countersignQuote(actor: Actor, id: string) {
  const q = await load(actor, id);
  if (actor.kind !== "user") throw new ForbiddenError("Only a person can countersign");
  if (!q.countersign) throw new ValidationError("This proposal doesn't ask for a countersignature");
  if (q.status !== "accepted") throw new ValidationError("The customer hasn't approved this proposal yet");
  if (q.countersignedAt) throw new ValidationError("This proposal is already countersigned");
  if (q.countersignUserId && q.countersignUserId !== actor.id) throw new ForbiddenError(`${q.countersignName} countersigns this proposal`);
  await db.$transaction(async (tx) => {
    const done = await tx.quote.updateMany({ where: { id, countersignedAt: null }, data: { countersignedAt: new Date(), countersignName: actor.name } });
    if (!done.count) throw new ValidationError("This proposal is already countersigned");
    await recordActivity(tx, actor, { type: "quote_countersigned", jobId: q.jobId, quoteId: id, body: `Proposal ${q.number} countersigned by ${actor.name}` });
  });
}

async function load(actor: Actor, id: string) {
  const q = await db.quote.findUnique({ where: { id }, include });
  if (!q || !canWorkIn(actor, q.companyId)) throw new NotFoundError("Proposal not found");
  return view(q);
}
export const getQuote = load;

/** Locks the row so two edits (or an edit and the customer's approval) can't cross. */
async function lock(tx: Tx, id: string) {
  await tx.$queryRaw`SELECT "id" FROM "Quote" WHERE "id" = ${id} FOR UPDATE`;
  return view(await tx.quote.findUniqueOrThrow({ where: { id }, include }));
}

/** Runs an edit: only drafts and sent (pending) proposals change. Keeps the estimate's price on the job in step. */
async function edit<T>(actor: Actor, id: string, what: string, fn: (tx: Tx, q: QuoteView) => Promise<T>): Promise<T> {
  await load(actor, id);
  return db.$transaction(async (tx) => {
    const q = await lock(tx, id);
    if (!q.editable) throw new ValidationError(q.status === "accepted" ? "This proposal is approved, so it can't change. Duplicate it to make a new one." : `This proposal is ${q.status}. Duplicate it to make a new one.`);
    const out = await fn(tx, q);
    await tx.quote.update({ where: { id }, data: { version: { increment: 1 } } });
    const after = await lock(tx, id);
    if (after.job.status === "estimating") await tx.job.update({ where: { id: after.jobId }, data: { totalCents: after.totals.totalCents } });
    if (q.status === "sent" && what) await recordActivity(tx, actor, { type: "quote_edited", jobId: q.jobId, quoteId: id, body: `${what} after sending` });
    return out;
  });
}

async function remodelCompany(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company || company.kind !== "remodel") throw new ValidationError("Proposals here are for the remodeling company");
  return company;
}

// ---------- templates (what a new proposal starts from) ----------

const templateData = z.object({
  depositBps: z.number().int().optional(),
  depositCents: z.number().int().nullable().optional(),
  taxRateBps: z.number().int().optional(),
  clientNote: z.string().optional(),
  settings: z.record(z.string(), z.boolean()).optional(),
  packages: z.array(z.object({ key: z.string(), name: z.string(), description: z.string(), priceCents: z.number().int().nullable(), taxManual: z.boolean(), hideNotIncluded: z.boolean(), recommended: z.boolean().default(false) })).default([]),
  items: z.array(z.object({ packageKey: z.string().nullable(), name: z.string(), description: z.string(), qty: z.number(), unit: z.string(), unitCents: z.number().int(), taxable: z.boolean(), optional: z.boolean(), textOnly: z.boolean(), kind: z.string().optional(), measurements: z.record(z.string(), z.number()).optional() })).default([]),
  sections: z.array(z.object({ title: z.string(), body: z.string() })).default([]),
  milestones: z.array(z.object({ label: z.string(), percentBps: z.number().int(), cents: z.number().int().nullable().optional() })).default([]),
});
type TemplateData = z.infer<typeof templateData>;
const SETTING_KEYS = ["showSchedule", "showSchedulePct", "quantityOnly", "hideTotal", "hideTopDeposit", "hideBottomDeposit", "allowReject", "allowChanges", "countersign"] as const;
export type QuoteSettingKey = (typeof SETTING_KEYS)[number];

function snapshot(q: QuoteView): TemplateData {
  return {
    depositBps: q.depositBps,
    depositCents: q.depositCents,
    taxRateBps: q.taxRateBps,
    clientNote: q.clientNote,
    settings: Object.fromEntries(SETTING_KEYS.map((k) => [k, q[k]])),
    packages: q.packages.map((p) => ({ key: p.id, name: p.name, description: p.description, priceCents: p.priceCents, taxManual: p.taxManual, hideNotIncluded: p.hideNotIncluded, recommended: p.recommended })),
    items: q.items.map((i) => ({ packageKey: i.packageId, name: i.name, description: i.description, qty: i.qty, unit: i.unit, unitCents: i.unitCents, taxable: i.taxable, optional: i.optional, textOnly: i.textOnly, kind: i.kind, measurements: measurementsOf(i.measurements) as Record<string, number> })),
    sections: q.sections.map((s) => ({ title: s.title, body: s.body })),
    milestones: q.milestones.map((m) => ({ label: m.label, percentBps: m.percentBps, cents: m.cents })),
  };
}

async function fill(tx: Tx, quoteId: string, data: TemplateData) {
  const keys = new Map<string, string>();
  for (const [sortOrder, p] of data.packages.entries()) {
    const row = await tx.quotePackage.create({ data: { quoteId, sortOrder, name: p.name, description: p.description, priceCents: p.priceCents, taxManual: p.taxManual, hideNotIncluded: p.hideNotIncluded, recommended: p.recommended } });
    keys.set(p.key, row.id);
  }
  await tx.quoteItem.createMany({ data: data.items.map((i, sortOrder) => ({ quoteId, sortOrder, packageId: i.packageKey ? (keys.get(i.packageKey) ?? null) : null, name: i.name, description: i.description, qty: i.qty, unit: i.unit, unitCents: i.unitCents, taxable: i.taxable, optional: i.optional, textOnly: i.textOnly, kind: i.kind === "product" ? "product" : "service", measurements: measurementsOf(i.measurements) })) });
  await tx.quoteSection.createMany({ data: data.sections.map((s, sortOrder) => ({ quoteId, sortOrder, ...s })) });
  await tx.quoteMilestone.createMany({ data: data.milestones.map((m, sortOrder) => ({ quoteId, sortOrder, label: m.label, percentBps: m.percentBps, cents: m.cents ?? null })) });
  const settings = Object.fromEntries(Object.entries(data.settings ?? {}).filter(([k]) => (SETTING_KEYS as readonly string[]).includes(k)));
  await tx.quote.update({
    where: { id: quoteId },
    data: { ...settings, ...(data.depositBps !== undefined ? { depositBps: data.depositBps } : {}), ...(data.depositCents !== undefined ? { depositCents: data.depositCents } : {}), ...(data.taxRateBps !== undefined ? { taxRateBps: data.taxRateBps } : {}), ...(data.clientNote ? { clientNote: data.clientNote } : {}) },
  });
}

// ---------- create / list ----------

const newQuoteInput = z.object({
  jobId: z.string().optional(),
  customerId: z.string().optional(),
  title: z.string().trim().max(200).optional(),
  templateId: z.string().optional(),
  /** A new customer, when no customerId: found by phone/email first, like the sales pipeline does. */
  newCustomer: z
    .object({ name: z.string().trim().min(1, "Enter the customer's name").max(200), phone: z.string().trim().max(40), email: z.string().trim().max(200), street: z.string().trim().max(200), city: z.string().trim().max(100), state: z.string().trim().max(2), zip: z.string().trim().max(10) })
    .optional(),
});
export type NewQuoteInput = z.input<typeof newQuoteInput>;

/** A new proposal, on an existing job or a new Estimating job for the customer. Starts from a template when given (or the default one). */
export async function createQuote(actor: Actor, companyId: string, raw: NewQuoteInput) {
  const input = newQuoteInput.parse(raw);
  const company = await remodelCompany(actor, companyId);
  let jobId = input.jobId;
  if (jobId) {
    const job = await db.job.findUnique({ where: { id: jobId } });
    if (!job || job.companyId !== companyId) throw new NotFoundError("Job not found");
    if (job.customerId) await checkServiceable(actor, job.customerId);
  } else if (input.customerId) {
    const customer = await getCustomer(actor, input.customerId);
    await checkServiceable(actor, customer.id);
  } else if (!input.newCustomer) throw new ValidationError("Pick the customer");
  const template = input.templateId
    ? await db.quoteTemplate.findFirst({ where: { id: input.templateId, companyId } })
    : await db.quoteTemplate.findFirst({ where: { companyId, isDefault: true, active: true } });
  if (input.templateId && !template) throw new NotFoundError("Template not found");
  return db.$transaction(async (tx) => {
    if (!jobId) {
      let customerId = input.customerId;
      if (!customerId) {
        const n = input.newCustomer!;
        const made = await findOrCreateCustomer(tx, actor, { name: n.name, phone: n.phone || undefined, email: n.email || undefined, type: "residential" });
        if (made.doNotService) throw new ValidationError(`${made.name} is marked do not service`);
        if (n.street) await findOrCreateProperty(tx, made.id, { street: n.street, unit: undefined, city: n.city || undefined, state: n.state || undefined, zip: n.zip || undefined, county: undefined, notes: undefined });
        customerId = made.id;
      }
      const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId }, include: { properties: { orderBy: { createdAt: "asc" }, take: 1 } } });
      const number = `${company.jobPrefix}-${await nextNumber(tx, `job_${companyId}`)}`;
      const job = await tx.job.create({
        data: { companyId, number, customerId: customer.id, propertyId: customer.properties[0]?.id ?? null, title: input.title || template?.name || `${customer.name} project`, status: "estimating", totalCents: 0, depositCents: 0 },
      });
      await recordActivity(tx, actor, { type: "job_created", jobId: job.id, body: `Job ${number} created for a new proposal` });
      jobId = job.id;
    }
    const quote = await tx.quote.create({
      data: {
        companyId,
        jobId,
        number: `${company.jobPrefix}-P-${await nextNumber(tx, `quote_${companyId}`)}`,
        token: randomToken(),
        salesperson: nameOf(actor),
        taxRateBps: company.quoteTaxBps,
        depositBps: company.quoteDepositBps,
        expiresOn: company.quoteExpiresDays > 0 ? plusDays(today(), company.quoteExpiresDays) : null,
        createdByName: nameOf(actor),
        // The switches new proposals start with (Settings -> Proposal page); a template's own settings win below.
        ...Object.fromEntries(SETTING_KEYS.map((k) => [k, proposalPageOf(company.proposalPage).defaults[k]])),
      },
    });
    if (template) await fill(tx, quote.id, templateData.parse(template.data));
    await recordActivity(tx, actor, { type: "quote_created", jobId, quoteId: quote.id, body: `Proposal ${quote.number} started${template ? ` from the template "${template.name}"` : ""}` });
    const deal = await tx.deal.findUnique({ where: { jobId } });
    if (deal && (deal.stage === "cold" || deal.stage === "warm" || deal.stage === "estimate_requested" || deal.stage === "estimate_scheduled")) {
      await tx.deal.update({ where: { id: deal.id }, data: { stage: "in_draft", customStageId: null } }); await noteCardMoved(tx, { kind: "deal", id: deal.id });
      await recordActivity(tx, actor, { type: "deal_stage", dealId: deal.id, customerId: deal.customerId, body: "Stage changed to In Draft" });
    }
    return quote;
  });
}

/** From the sales pipeline: the deal's estimate job (made if needed) gets a new proposal. */
export async function createDealQuote(actor: Actor, dealId: string) {
  const deal = await db.deal.findUnique({ where: { id: dealId } });
  if (!deal || !canWorkIn(actor, deal.companyId)) throw new NotFoundError("Deal not found");
  if (deal.stage === "won") throw new ValidationError("This deal is already a job");
  let jobId = deal.jobId;
  if (!jobId) {
    const { createDealEstimate } = await import("./deals");
    jobId = (await createDealEstimate(actor, dealId)).id;
  }
  return createQuote(actor, deal.companyId, { jobId });
}

export type QuoteFilter = "open" | "all" | "draft" | "sent" | "accepted" | "rejected" | "archived";

export async function listQuotes(actor: Actor, opts: { companyId: string; filter?: QuoteFilter; q?: string; jobId?: string }) {
  await remodelCompany(actor, opts.companyId);
  const filter = opts.filter ?? "all";
  const q = opts.q?.trim();
  const has = (s: string) => ({ contains: s, mode: "insensitive" as const });
  const rows = await db.quote.findMany({
    where: {
      companyId: opts.companyId,
      ...(opts.jobId ? { jobId: opts.jobId } : {}),
      ...(filter === "open" ? { status: { in: ["draft", "sent"] } } : filter === "all" ? { status: { not: "archived" } } : { status: filter }),
      ...(q ? { OR: [{ number: has(q) }, { displayName: has(q) }, { job: { title: has(q) } }, { job: { number: has(q) } }, { job: { customer: { name: has(q) } } }] } : {}),
    },
    include,
    orderBy: { createdAt: "desc" },
    take: 1000,
  });
  return rows.map(view);
}

/** The Bulldog job page and deal page list these. */
export const quotesForJob = (actor: Actor, companyId: string, jobId: string) => listQuotes(actor, { companyId, jobId, filter: "all" });

// ---------- header ----------

const metaInput = z.object({
  displayName: z.string().trim().max(200),
  expiresOn: z.string().trim().refine((v) => v === "" || isDate(v), "Pick a date"),
  salesperson: z.string().trim().max(200),
});
export async function saveQuoteMeta(actor: Actor, id: string, raw: z.input<typeof metaInput>) {
  const input = metaInput.parse(raw);
  await edit(actor, id, "", (tx) => tx.quote.update({ where: { id }, data: { ...input, expiresOn: input.expiresOn || null } }));
}

// ---------- line items ----------

const itemInput = z.object({
  name: z.string().trim().min(1, "Give the item a name").max(200),
  description: z.string().trim().max(20_000),
  qty: z.number().min(0, "Quantity can't be negative").max(1_000_000),
  unit: z.string().trim().max(20),
  // A line can be a credit (promo, discount) with a negative price, as in DripJobs.
  unitCents: z.number().int().min(-2_000_000_000).max(2_000_000_000, "That amount is too large"),
  taxable: z.boolean(),
  optional: z.boolean(),
  textOnly: z.boolean(),
  packageId: z.string().nullable(),
  kind: z.enum(["service", "product"]).default("service"),
  measurements: z.record(z.string(), z.number().min(0, "Measurements can't be negative").max(1_000_000)).default({}),
  saveToCatalog: z.boolean().default(false),
});
export type QuoteItemInput = z.input<typeof itemInput>;

export async function saveQuoteItem(actor: Actor, quoteId: string, itemId: string | null, raw: QuoteItemInput) {
  const input = itemInput.parse(raw);
  const { saveToCatalog, ...rest } = input;
  const data = { ...rest, measurements: measurementsOf(rest.measurements) };
  if (data.textOnly) Object.assign(data, { unitCents: 0, qty: 1, optional: false });
  return edit(actor, quoteId, itemId ? `"${data.name}" changed` : `"${data.name}" added`, async (tx, q) => {
    if (data.packageId && !q.packages.some((p) => p.id === data.packageId)) throw new ValidationError("That package isn't on this proposal");
    if (saveToCatalog && !data.textOnly) await tx.catalogItem.create({ data: { companyId: q.companyId, name: data.name, description: data.description, unit: data.unit || "ea", unitCents: data.unitCents, taxable: data.taxable, kind: data.kind } });
    if (itemId) {
      const { count } = await tx.quoteItem.updateMany({ where: { id: itemId, quoteId }, data: { ...data, unit: data.unit || "ea" } });
      if (!count) throw new NotFoundError("Item not found");
      return itemId;
    }
    const row = await tx.quoteItem.create({ data: { ...data, unit: data.unit || "ea", quoteId, sortOrder: q.items.length ? Math.max(...q.items.map((i) => i.sortOrder)) + 1 : 0 } });
    return row.id;
  });
}

export async function deleteQuoteItem(actor: Actor, quoteId: string, itemId: string) {
  await edit(actor, quoteId, "A line was removed", async (tx) => {
    const { count } = await tx.quoteItem.deleteMany({ where: { id: itemId, quoteId } });
    if (!count) throw new NotFoundError("Item not found");
  });
}

export async function duplicateQuoteItem(actor: Actor, quoteId: string, itemId: string) {
  await edit(actor, quoteId, "A line was copied", async (tx, q) => {
    const i = q.items.find((x) => x.id === itemId);
    if (!i) throw new NotFoundError("Item not found");
    await tx.quoteItem.updateMany({ where: { quoteId, sortOrder: { gt: i.sortOrder } }, data: { sortOrder: { increment: 1 } } });
    await tx.quoteItem.create({ data: { quoteId, packageId: i.packageId, name: `${i.name} (copy)`.slice(0, 200), description: i.description, qty: i.qty, unit: i.unit, unitCents: i.unitCents, taxable: i.taxable, optional: i.optional, textOnly: i.textOnly, kind: i.kind, measurements: measurementsOf(i.measurements), sortOrder: i.sortOrder + 1 } });
  });
}

/** Up or down one place. */
export async function moveQuoteItem(actor: Actor, quoteId: string, itemId: string, dir: "up" | "down") {
  await edit(actor, quoteId, "", async (tx, q) => {
    const idx = q.items.findIndex((x) => x.id === itemId);
    const other = q.items[dir === "up" ? idx - 1 : idx + 1];
    if (idx < 0) throw new NotFoundError("Item not found");
    if (!other) return;
    const me = q.items[idx]!;
    await tx.quoteItem.update({ where: { id: me.id }, data: { sortOrder: other.sortOrder } });
    await tx.quoteItem.update({ where: { id: other.id }, data: { sortOrder: me.sortOrder } });
  });
}

/** Drag to reorder: every line of the proposal, in its new order. */
export async function reorderQuoteItems(actor: Actor, quoteId: string, ids: string[]) {
  await edit(actor, quoteId, "", async (tx, q) => {
    if (ids.length !== q.items.length || new Set(ids).size !== ids.length || q.items.some((i) => !ids.includes(i.id))) throw new ValidationError("The lines changed while you had this open. Reload the page and try again.");
    for (const [sortOrder, id] of ids.entries()) await tx.quoteItem.update({ where: { id }, data: { sortOrder } });
  });
}

export async function setItemPackage(actor: Actor, quoteId: string, itemId: string, packageId: string | null) {
  await edit(actor, quoteId, "A line moved between packages", async (tx, q) => {
    if (packageId && !q.packages.some((p) => p.id === packageId)) throw new ValidationError("That package isn't on this proposal");
    const { count } = await tx.quoteItem.updateMany({ where: { id: itemId, quoteId }, data: { packageId } });
    if (!count) throw new NotFoundError("Item not found");
  });
}

// ---------- packages ----------

const packageInput = z.object({
  name: z.string().trim().min(1, "Name the package").max(120),
  description: z.string().trim().max(500),
  priceCents: cents.nullable(),
  taxManual: z.boolean(),
  hideNotIncluded: z.boolean(),
});
export type QuotePackageInput = z.input<typeof packageInput>;

export async function saveQuotePackage(actor: Actor, quoteId: string, packageId: string | null, raw: QuotePackageInput) {
  const input = packageInput.parse(raw);
  await edit(actor, quoteId, `Package "${input.name}" ${packageId ? "changed" : "added"}`, async (tx, q) => {
    if (packageId) {
      const { count } = await tx.quotePackage.updateMany({ where: { id: packageId, quoteId }, data: input });
      if (!count) throw new NotFoundError("Package not found");
    } else {
      if (q.packages.length >= 6) throw new ValidationError("A proposal can have up to 6 packages");
      await tx.quotePackage.create({ data: { ...input, quoteId, sortOrder: q.packages.length } });
    }
  });
}

/** DripJobs' "Mark as Recommended": at most one package per proposal carries the badge; null takes it off. */
export async function recommendQuotePackage(actor: Actor, quoteId: string, packageId: string | null) {
  await edit(actor, quoteId, packageId ? "A package was marked as recommended" : "Recommendation removed", async (tx, q) => {
    if (packageId && !q.packages.some((p) => p.id === packageId)) throw new NotFoundError("Package not found");
    await tx.quotePackage.updateMany({ where: { quoteId }, data: { recommended: false } });
    if (packageId) await tx.quotePackage.update({ where: { id: packageId }, data: { recommended: true } });
  });
}

/** Its lines stay on the proposal, as lines that come with every package. */
export async function deleteQuotePackage(actor: Actor, quoteId: string, packageId: string) {
  await edit(actor, quoteId, "A package was removed", async (tx) => {
    await tx.quoteItem.updateMany({ where: { quoteId, packageId }, data: { packageId: null } });
    const { count } = await tx.quotePackage.deleteMany({ where: { id: packageId, quoteId } });
    if (!count) throw new NotFoundError("Package not found");
  });
}

// ---------- discount, settings, notes ----------

/**
 * A dollar amount or a percent (basis points, follows the subtotal) off before tax; both 0 removes it. `discountId` copies a
 * saved discount instead (its name becomes the label unless one is typed).
 */
export async function setQuoteDiscount(actor: Actor, quoteId: string, raw: { discountCents?: number; discountBps?: number; discountLabel: string; discountId?: string }) {
  let input = z.object({ discountCents: cents.default(0), discountBps: z.number().int().min(0).max(10_000, "A percent can't be over 100").default(0), discountLabel: z.string().trim().max(120) }).parse(raw);
  if (raw.discountId) {
    const q = await db.quote.findUnique({ where: { id: quoteId }, select: { companyId: true } });
    const d = q && (await db.discount.findFirst({ where: { id: raw.discountId, companyId: q.companyId, active: true } }));
    if (!d) throw new NotFoundError("Saved discount not found");
    input = { discountCents: d.amountCents ?? 0, discountBps: d.percentBps ?? 0, discountLabel: input.discountLabel || d.name };
  }
  if (input.discountCents && input.discountBps) throw new ValidationError("Enter a percent or a dollar amount, not both");
  const what = input.discountBps ? `${formatPct(input.discountBps)}` : input.discountCents ? formatCents(input.discountCents) : "";
  await edit(actor, quoteId, what ? `Discount set to ${what}` : "Discount removed", (tx) => tx.quote.update({ where: { id: quoteId }, data: input }));
}

/** Terms for this proposal only (null = go back to the terms in Settings -> Proposals). Draft or sent proposals only. */
export async function setQuoteTerms(actor: Actor, quoteId: string, raw: { terms: string | null }) {
  const terms = raw.terms === null ? null : z.string().trim().min(1, "Write the terms, or use the terms from Settings").max(100_000).parse(raw.terms);
  await edit(actor, quoteId, terms === null ? "Terms set back to the ones in Settings" : "Terms changed for this proposal", async (tx, q) => {
    if (terms !== null) return tx.quote.update({ where: { id: quoteId }, data: { customTerms: true, terms } });
    // A sent proposal keeps showing what it was sent with until it is resent; refresh it to today's terms.
    return tx.quote.update({ where: { id: quoteId }, data: { customTerms: false, terms: q.status === "draft" ? "" : q.company.quoteTerms } });
  });
}

const settingsInput = z.object({
  depositBps: bps("The deposit"),
  /** A fixed deposit in cents; null/absent = use the percent. */
  depositCents: z.number().int().min(0, "The deposit can't be negative").max(2_000_000_000).nullable().optional(),
  taxRateBps: bps("The tax rate"),
  milestones: z
    .array(
      z
        .object({ label: z.string().trim().min(1, "Name each payment").max(80), percentBps: bps("A payment"), cents: z.number().int().min(1, "Each payment needs an amount").max(2_000_000_000).nullable().optional() })
        .refine((m) => (m.cents ?? null) !== null || m.percentBps > 0, "Each payment needs a percent or an amount"),
    )
    .max(10, "Up to 10 payments"),
  flags: z.object(Object.fromEntries(SETTING_KEYS.map((k) => [k, z.boolean().optional()])) as Record<QuoteSettingKey, z.ZodOptional<z.ZodBoolean>>),
  /** Who countersigns (a person who works in this company); null = whoever from the office signs. */
  countersignUserId: z.string().max(100).nullable().optional(),
  videoUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => !v || videoEmbedUrl(v) || /^https:\/\/\S+$/.test(v), "Paste the video's https:// link")
    .optional(),
});
export type QuoteSettingsInput = z.input<typeof settingsInput>;

export async function saveQuoteSettings(actor: Actor, quoteId: string, raw: QuoteSettingsInput) {
  const input = settingsInput.parse(raw);
  const pctDeposit = input.depositCents === null || input.depositCents === undefined ? input.depositBps : 0;
  if (pctDeposit + input.milestones.reduce((s, m) => s + (m.cents ? 0 : m.percentBps), 0) > 10_000) throw new ValidationError("The deposit and payments add up to more than 100%");
  await edit(actor, quoteId, "Payment and display settings changed", async (tx, q) => {
    let countersign: { countersignUserId?: string | null; countersignName?: string } = {};
    if (input.countersignUserId !== undefined) {
      if (input.countersignUserId) {
        const u = await tx.user.findUnique({ where: { id: input.countersignUserId } });
        if (!u || !u.active || !canWorkIn({ kind: "user", id: u.id, role: u.role, name: u.name, email: u.email, companyIds: u.companyIds }, q.companyId)) throw new ValidationError("Pick someone who works in this company");
        countersign = { countersignUserId: u.id, countersignName: u.name };
      } else countersign = { countersignUserId: null, countersignName: "" };
    }
    await tx.quote.update({ where: { id: quoteId }, data: { depositBps: input.depositBps, ...(input.depositCents !== undefined ? { depositCents: input.depositCents } : {}), taxRateBps: input.taxRateBps, ...input.flags, ...countersign, ...(input.videoUrl !== undefined ? { videoUrl: input.videoUrl } : {}) } });
    await tx.quoteMilestone.deleteMany({ where: { quoteId } });
    await tx.quoteMilestone.createMany({ data: input.milestones.map((m, sortOrder) => ({ label: m.label, percentBps: m.cents ? 0 : m.percentBps, cents: m.cents ?? null, quoteId, sortOrder })) });
  });
}

export async function saveQuoteNotes(actor: Actor, quoteId: string, raw: { clientNote: string; crewNote: string; companyNote: string }) {
  const s = z.string().trim().max(10_000);
  const input = z.object({ clientNote: s, crewNote: s, companyNote: s }).parse(raw);
  // Crew and company notes are internal, so they can change even after approval.
  const q = await load(actor, quoteId);
  if (!q.editable && input.clientNote !== q.clientNote) throw new ValidationError("The note to the customer can't change once the proposal is decided");
  await db.$transaction(async (tx) => {
    await tx.quote.update({ where: { id: quoteId }, data: input });
    await recordActivity(tx, actor, { type: "quote_notes", jobId: q.jobId, quoteId, body: "Notes changed" });
  });
}

// ---------- sections ----------

const sectionInput = z.object({ title: z.string().trim().min(1, "Give the section a title").max(200), body: z.string().trim().max(50_000), saveAsTemplate: z.boolean().default(false) });
export type QuoteSectionInput = z.input<typeof sectionInput>;

export async function saveQuoteSection(actor: Actor, quoteId: string, sectionId: string | null, raw: QuoteSectionInput) {
  const { saveAsTemplate, ...input } = sectionInput.parse(raw);
  await edit(actor, quoteId, `Section "${input.title}" ${sectionId ? "changed" : "added"}`, async (tx, q) => {
    if (saveAsTemplate) await tx.quoteSectionTemplate.create({ data: { companyId: q.companyId, ...input } });
    if (sectionId) {
      const { count } = await tx.quoteSection.updateMany({ where: { id: sectionId, quoteId }, data: input });
      if (!count) throw new NotFoundError("Section not found");
    } else await tx.quoteSection.create({ data: { ...input, quoteId, sortOrder: q.sections.length ? Math.max(...q.sections.map((s) => s.sortOrder)) + 1 : 0 } });
  });
}

export async function deleteQuoteSection(actor: Actor, quoteId: string, sectionId: string) {
  await edit(actor, quoteId, "A section was removed", async (tx) => {
    const { count } = await tx.quoteSection.deleteMany({ where: { id: sectionId, quoteId } });
    if (!count) throw new NotFoundError("Section not found");
  });
}

export async function moveQuoteSection(actor: Actor, quoteId: string, sectionId: string, dir: "up" | "down") {
  await edit(actor, quoteId, "", async (tx, q) => {
    const idx = q.sections.findIndex((x) => x.id === sectionId);
    const other = q.sections[dir === "up" ? idx - 1 : idx + 1];
    if (idx < 0) throw new NotFoundError("Section not found");
    if (!other) return;
    const me = q.sections[idx]!;
    await tx.quoteSection.update({ where: { id: me.id }, data: { sortOrder: other.sortOrder } });
    await tx.quoteSection.update({ where: { id: other.id }, data: { sortOrder: me.sortOrder } });
  });
}

export async function listSectionTemplates(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  return db.quoteSectionTemplate.findMany({ where: { companyId }, orderBy: { title: "asc" } });
}

export async function deleteSectionTemplate(actor: Actor, id: string) {
  const t = await db.quoteSectionTemplate.findUnique({ where: { id } });
  if (!t || !canWorkIn(actor, t.companyId)) throw new NotFoundError("Section template not found");
  await db.quoteSectionTemplate.delete({ where: { id } });
}

// ---------- files ----------

/** Server actions accept up to 4 MB (next.config.ts). */
const MAX_FILE = 4 * 1024 * 1024;
const FILE_TYPES = /^(image\/(png|jpeg|gif|webp|heic|heif)|application\/pdf)$/;

export async function addQuoteFile(actor: Actor, quoteId: string, file: { name: string; type: string; bytes: Buffer }, opts: { itemId?: string } = {}) {
  if (!file.bytes.length) throw new ValidationError("Pick a file");
  if (file.bytes.length > MAX_FILE) throw new ValidationError("Files can be up to 4 MB");
  if (!FILE_TYPES.test(file.type)) throw new ValidationError("Photos and PDFs only");
  const q = await load(actor, quoteId);
  const line = opts.itemId ? q.items.find((i) => i.id === opts.itemId) : null;
  if (opts.itemId && !line) throw new NotFoundError("Item not found");
  const blobPath = `quotes/${q.id}/${randomToken(8)}-${file.name.replace(/[^\w.-]+/g, "_").slice(-80)}`;
  await getBlobStore().put(blobPath, file.bytes, file.type);
  await db.$transaction(async (tx) => {
    // Added on a line: it shows there, not a second time with the proposal's own attachments.
    const f = await tx.quoteFile.create({ data: { quoteId, name: file.name.slice(0, 200), blobPath, contentType: file.type, size: file.bytes.length, shared: !line } });
    if (line) await tx.quoteItem.update({ where: { id: line.id }, data: { fileIds: { push: f.id } } });
    await recordActivity(tx, actor, { type: "quote_file", jobId: q.jobId, quoteId, body: `File added${line ? ` to "${line.name}"` : ""}: ${file.name}` });
  });
}

/** Which of the proposal's files show with a line. The same file can be on several lines. */
export async function setItemFiles(actor: Actor, quoteId: string, itemId: string, fileIds: string[]) {
  const q = await load(actor, quoteId);
  const line = q.items.find((i) => i.id === itemId);
  if (!line) throw new NotFoundError("Item not found");
  const ids = q.files.filter((f) => fileIds.includes(f.id)).map((f) => f.id);
  await db.quoteItem.update({ where: { id: itemId }, data: { fileIds: ids } });
}

export async function setQuoteFileShared(actor: Actor, quoteId: string, fileId: string, shared: boolean) {
  await load(actor, quoteId);
  const { count } = await db.quoteFile.updateMany({ where: { id: fileId, quoteId }, data: { shared } });
  if (!count) throw new NotFoundError("File not found");
}

export async function deleteQuoteFile(actor: Actor, quoteId: string, fileId: string) {
  const q = await load(actor, quoteId);
  const f = q.files.find((x) => x.id === fileId);
  if (!f) throw new NotFoundError("File not found");
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE "QuoteItem" SET "fileIds" = array_remove("fileIds", ${fileId}) WHERE "quoteId" = ${quoteId}`;
    await tx.quoteFile.delete({ where: { id: fileId } });
  });
  await getBlobStore().del(f.blobPath);
  await recordActivity(db, actor, { type: "quote_file", jobId: q.jobId, quoteId, body: `File removed: ${f.name}` });
}

/** Staff download; customers get shared files of sent proposals through quoteFileByToken. */
export async function quoteFile(actor: Actor, quoteId: string, fileId: string) {
  const q = await load(actor, quoteId);
  const f = q.files.find((x) => x.id === fileId);
  if (!f) throw new NotFoundError("File not found");
  return { file: f, blob: await getBlobStore().get(f.blobPath) };
}

// ---------- sending ----------

function checkReady(q: QuoteView) {
  if (q.status !== "draft" && q.status !== "sent") throw new ValidationError(`This proposal is ${q.status}`);
  if (q.totals.totalCents <= 0 && !q.packages.some((p) => p.priceCents !== null)) throw new ValidationError("Add at least one line with a price first");
}

/** Opens the private link (copies today's terms onto the proposal). Moves its deal to Proposal Sent. Sends nothing. */
export async function markQuoteSent(actor: Actor, id: string) {
  await load(actor, id);
  return db.$transaction(async (tx) => {
    const q = await lock(tx, id);
    checkReady(q);
    if (q.status === "draft") {
      await tx.quote.update({ where: { id }, data: { status: "sent", sentAt: new Date(), ...(q.customTerms ? {} : { terms: q.company.quoteTerms }) } });
      await recordActivity(tx, actor, { type: "quote_sent", jobId: q.jobId, quoteId: id, body: `Proposal ${q.number} for ${formatCents(q.totals.totalCents)} is ready for the customer` });
      const deal = await tx.deal.findUnique({ where: { jobId: q.jobId } });
      if (deal && deal.stage !== "won" && deal.stage !== "proposal_sent") {
        await tx.deal.update({ where: { id: deal.id }, data: { stage: "proposal_sent", customStageId: null } }); await noteCardMoved(tx, { kind: "deal", id: deal.id });
        await recordActivity(tx, actor, { type: "deal_stage", dealId: deal.id, customerId: deal.customerId, body: "Stage changed to Proposal Sent" });
      }
    }
    return { link: q.link };
  });
}

/** Texts the link from Bulldog's own number. Only when the office presses it. */
export async function textQuote(actor: Actor, id: string) {
  const q = await load(actor, id);
  const c = q.job.customer;
  if (!c?.phone) throw new ValidationError("This customer has no phone number. Copy the link instead.");
  if (c.smsOptOut) throw new ValidationError("This customer asked not to get texts. Copy the link and send it another way.");
  if (!textClientFor(q.company)) throw new ValidationError(`${q.company.shortName} has no texting number in Settings yet. Copy the link instead.`);
  const blocked = blockedReason(q.company, "sms", c.phone);
  if (blocked) throw new ValidationError(blocked);
  checkReady(q);
  await markQuoteSent(actor, id);
  try {
    await sendTextAs(q.company, { to: c.phone, content: `Hi ${c.name.split(" ")[0]}, here is your proposal from ${q.company.name}: ${q.link}` });
  } catch (e) {
    console.error("[quote text]", e);
    throw new ValidationError("The text didn't go through. Copy the link and send it yourself.");
  }
  await recordActivity(db, actor, { type: "quote_texted", jobId: q.jobId, quoteId: id, body: `Proposal ${q.number} texted to ${c.name}` });
}

// ---------- approval ----------

function agreementHash(q: QuoteView, choice: { packageId: string | null; optionIds: string[] }, totals: ReturnType<typeof quoteTotals>) {
  const canonical = JSON.stringify({
    quote: q.id,
    number: q.number,
    version: q.version,
    package: choice.packageId ? q.packages.find((p) => p.id === choice.packageId)?.name : null,
    items: q.items.map((i) => [i.packageId, i.name, i.description, i.qty, i.unit, i.unitCents, i.taxable, i.optional, i.textOnly, choice.optionIds.includes(i.id)]),
    totals: [totals.subtotalCents, totals.discountCents, totals.taxCents, totals.totalCents, totals.depositCents],
    sections: q.sections.map((s) => [s.title, s.body]),
    terms: q.terms,
  });
  return createHash("sha256").update(canonical).digest("hex");
}

/** Approval effects shared by the customer's signature and the office's "Approve without signature". */
async function approve(tx: Tx, actor: Actor, q: QuoteView, choice: { packageId: string | null; optionIds: string[] }, signature: Prisma.QuoteUpdateInput) {
  const totals = quoteTotals(q, choice);
  await tx.quote.update({
    where: { id: q.id },
    data: { ...signature, status: "accepted", acceptedAt: new Date(), acceptedPackageId: totals.packageId, acceptedOptionIds: totals.optionIds, acceptedTotalCents: totals.totalCents, contentHash: agreementHash(q, { packageId: totals.packageId, optionIds: totals.optionIds }, totals) },
  });
  const pkg = q.packages.find((p) => p.id === totals.packageId);
  await recordActivity(tx, actor, { type: "quote_accepted", jobId: q.jobId, quoteId: q.id, customerId: q.job.customerId, body: `Proposal ${q.number} approved${pkg ? ` (${pkg.name})` : ""} for ${formatCents(totals.totalCents)}` });
  // The job now has a price and is ready to schedule.
  const job = await tx.job.findUniqueOrThrow({ where: { id: q.jobId } });
  await tx.job.update({ where: { id: q.jobId }, data: { totalCents: totals.totalCents, depositCents: totals.depositCents, ...(job.status === "estimating" || job.status === "cancelled" ? { status: "scheduled", jobStage: null } : {}) } });
  if (job.status === "estimating" || job.status === "cancelled") await dripJobMoved(tx, q.jobId);
  if (job.status === "estimating" || job.status === "cancelled") await recordActivity(tx, actor, { type: "job_status", jobId: q.jobId, body: "Status changed to Scheduled", data: { why: "proposal approved" } });
  const deal = await tx.deal.findUnique({ where: { jobId: q.jobId } });
  if (deal && deal.stage !== "won") {
    await tx.deal.update({ where: { id: deal.id }, data: { stage: "won", wonAt: new Date(), customStageId: null } }); await noteCardMoved(tx, { kind: "deal", id: deal.id });
    await recordActivity(tx, actor, { type: "deal_stage", dealId: deal.id, customerId: deal.customerId, body: "Stage changed to Won (proposal approved)" });
  }
  // The deposit invoice, already sent (open on the customer's link, payments can be entered); the entry points email it
  // after the transaction (emailApprovalInvoiceSoon).
  let invoiceId: string | null = null;
  if (totals.depositCents > 0) {
    const number = `${q.company.jobPrefix}-INV-${await nextNumber(tx, `invoice_${q.companyId}`)}`;
    const issuedOn = today();
    ({ id: invoiceId } = await tx.invoice.create({
      data: {
        companyId: q.companyId,
        jobId: q.jobId,
        number,
        token: randomToken(),
        title: `Deposit: ${q.displayName || q.job.title}`,
        issuedOn,
        dueOn: issuedOn,
        createdByName: "Proposal approval",
        status: "sent",
        sentAt: new Date(),
        quoteId: q.id,
        items: { create: [{ sortOrder: 0, description: q.depositCents !== null ? `Deposit on proposal ${q.number}` : `Deposit (${formatPct(q.depositBps)}) on proposal ${q.number}`, qty: 1, unitCents: totals.depositCents }] },
      },
      select: { id: true },
    }));
    await recordActivity(tx, actor, { type: "invoice_sent", jobId: q.jobId, body: `Deposit invoice ${number} for ${formatCents(totals.depositCents)} is open for the customer` });
  }
  return { ...totals, invoiceId };
}

const choiceInput = z.object({ packageId: z.string().nullable().optional(), optionIds: z.array(z.string()).max(200).default([]) });

function checkChoice(q: QuoteView, choice: z.infer<typeof choiceInput>) {
  if (q.packages.length && !q.packages.some((p) => p.id === choice.packageId)) throw new ValidationError("Choose a package first");
  return { packageId: q.packages.length ? choice.packageId! : null, optionIds: choice.optionIds };
}

export async function approveWithoutSignature(actor: Actor, id: string, raw: { packageId?: string | null; optionIds?: string[]; signerName: string; note?: string }) {
  const choice = choiceInput.parse(raw);
  const name = z.string().trim().min(2, "Who approved it?").max(200).parse(raw.signerName);
  await load(actor, id);
  const r = await db.$transaction(async (tx) => {
    const q = await lock(tx, id);
    if (q.status !== "draft" && q.status !== "sent") throw new ValidationError(`This proposal is ${q.status}`);
    checkReady(q);
    if (q.status === "draft") await tx.quote.update({ where: { id }, data: { ...(q.customTerms ? {} : { terms: q.company.quoteTerms }), sentAt: new Date() } });
    const fresh = await lock(tx, id);
    return approve(tx, actor, fresh, checkChoice(fresh, choice), { signatureMethod: "staff", signerName: name, typedSignature: `Approved without signature by ${nameOf(actor)}${raw.note ? `: ${raw.note.slice(0, 300)}` : ""}` });
  });
  await (await import("./outbound")).emailApprovalInvoiceSoon(r.invoiceId);
  return r;
}

const signInput = choiceInput.extend({
  name: z.string().trim().min(2, "Enter your full name").max(200),
  email: z.string().trim().max(200).optional(),
  termsAccepted: z.literal(true, { message: "Please agree to the terms" }),
  esignConsent: z.literal(true, { message: "Please agree to sign electronically" }),
  signature: z.discriminatedUnion("type", [
    z.object({ type: z.literal("drawn"), dataUrl: z.string().startsWith("data:image/png;base64,").max(500_000) }),
    z.object({ type: z.literal("typed"), text: z.string().trim().min(2, "Type your signature").max(100) }),
  ]),
});
export type QuoteSignInput = z.input<typeof signInput>;

function signatureImage(dataUrl: string) {
  const buf = Buffer.from(dataUrl.slice("data:image/png;base64,".length), "base64");
  if (buf.length < 100 || buf.length > 300_000 || buf.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new ValidationError("Please draw your signature again");
  return buf;
}

/** What the customer's private link shows. Null for unknown links and drafts. */
export async function quoteByToken(token: string) {
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  const q = await db.quote.findUnique({ where: { token }, include });
  return q && q.status !== "draft" ? view(q) : null;
}

export async function markQuoteViewed(id: string) {
  const now = new Date();
  const q = await db.quote.update({ where: { id }, data: { viewCount: { increment: 1 }, lastViewedAt: now } });
  if (!q.firstViewedAt) {
    await db.quote.update({ where: { id }, data: { firstViewedAt: now } });
    await recordActivity(db, SYSTEM("Customer"), { type: "quote_viewed", jobId: q.jobId, quoteId: id, body: `Customer opened proposal ${q.number}` });
  }
}

function openForCustomer(q: QuoteView) {
  if (q.status === "accepted") throw new ValidationError("This proposal is already approved");
  if (q.status !== "sent") throw new ValidationError("This proposal is no longer open. Please contact us.");
  if (q.expired) throw new ValidationError("This proposal has expired. Please contact us for an updated one.");
}

/** The customer approves and signs on the proposal page. */
export async function acceptQuote(token: string, raw: QuoteSignInput, meta: { ip: string | null; userAgent: string | null }) {
  const input = signInput.parse(raw);
  const q0 = await quoteByToken(token);
  if (!q0) throw new NotFoundError("Proposal not found");
  openForCustomer(q0);
  const email = input.email ? normalizeEmail(input.email) : null;
  if (input.email && !email) throw new ValidationError("That email address doesn't look right");
  let signatureImagePath: string | null = null;
  if (input.signature.type === "drawn") {
    signatureImagePath = `quotes/${q0.id}/signature-${randomToken(6)}.png`;
    await getBlobStore().put(signatureImagePath, signatureImage(input.signature.dataUrl), "image/png");
  }
  const customer = SYSTEM("Customer");
  const r = await db.$transaction(async (tx) => {
    const q = await lock(tx, q0.id);
    openForCustomer(q);
    // The customer saw the version they loaded; if the office changed it since, they must look again.
    const choice = checkChoice(q, input);
    if (email && q.job.customerId && !q.job.customer?.email) await tx.customer.update({ where: { id: q.job.customerId }, data: { email } });
    return approve(tx, customer, q, choice, {
      signatureMethod: input.signature.type,
      typedSignature: input.signature.type === "typed" ? input.signature.text : null,
      signatureImagePath,
      signerName: input.name,
      signerEmail: email ?? q.job.customer?.email ?? "",
      signerIp: meta.ip,
      signerAgent: meta.userAgent?.slice(0, 500) ?? null,
    });
  });
  await (await import("./outbound")).emailApprovalInvoiceSoon(r.invoiceId);
  return r;
}

export async function rejectQuote(token: string, reason: string) {
  const text = z.string().trim().min(2, "Tell us why, so we can do better").max(2000).parse(reason);
  const q0 = await quoteByToken(token);
  if (!q0) throw new NotFoundError("Proposal not found");
  if (!q0.allowReject) throw new ForbiddenError("Please contact us about this proposal");
  const customer = SYSTEM("Customer");
  await db.$transaction(async (tx) => {
    const q = await lock(tx, q0.id);
    openForCustomer(q);
    await tx.quote.update({ where: { id: q.id }, data: { status: "rejected", rejectedAt: new Date(), rejectReason: text } });
    await recordActivity(tx, customer, { type: "quote_rejected", jobId: q.jobId, quoteId: q.id, customerId: q.job.customerId, body: `Customer declined proposal ${q.number}: ${text}` });
    const deal = await tx.deal.findUnique({ where: { jobId: q.jobId } });
    if (deal && deal.stage !== "won" && deal.stage !== "rejected") {
      await tx.deal.update({ where: { id: deal.id }, data: { stage: "rejected", customStageId: null } }); await noteCardMoved(tx, { kind: "deal", id: deal.id });
      await recordActivity(tx, customer, { type: "deal_stage", dealId: deal.id, customerId: deal.customerId, body: "Stage changed to Proposal Rejected (customer declined)" });
    }
  });
}

export async function requestQuoteChanges(token: string, request: string) {
  const text = z.string().trim().min(2, "What would you like changed?").max(4000).parse(request);
  const q = await quoteByToken(token);
  if (!q) throw new NotFoundError("Proposal not found");
  if (!q.allowChanges) throw new ForbiddenError("Please contact us about this proposal");
  // Once approved, what they ask for becomes a change order the office writes; the proposal itself stays as signed.
  if (q.status !== "accepted") openForCustomer(q);
  await db.quoteChangeRequest.create({ data: { quoteId: q.id, request: text, afterApproval: q.status === "accepted" } });
  const asked = await recordActivity(db, SYSTEM("Customer"), { type: "quote_change_request", jobId: q.jobId, quoteId: q.id, customerId: q.job.customerId, body: `Customer asked for ${q.status === "accepted" ? "an additional change on approved proposal" : "changes to"} ${q.number}: ${text}`, data: { request: text } });
  // "We got your comments" (Settings -> Automatic messages, off until the owner turns it on).
  await (await import("./reminders")).sendQuoteAuto(q.id, { kind: "change_request_replies", key: asked.id, feedback: text });
}

const REQUEST_FIELDS = { id: true, request: true, status: true, reply: true, createdAt: true, confirmedAt: true, resolvedAt: true } as const;

/** What the customer asked to change on a proposal that isn't approved yet and the office hasn't resolved. */
export async function waitingChangeRequests(actor: Actor, quoteId: string) {
  const q = await load(actor, quoteId);
  if (q.acceptedAt) return [];
  return db.quoteChangeRequest.findMany({ where: { quoteId, afterApproval: false, status: { not: "resolved" } }, orderBy: { createdAt: "desc" }, take: 20, select: REQUEST_FIELDS });
}

/** What the customer asked for since approving, newest first (the builder's Change Orders card). */
export async function changeRequestsFor(actor: Actor, quoteId: string) {
  const q = await load(actor, quoteId);
  if (!q.acceptedAt) return [];
  return db.quoteChangeRequest.findMany({ where: { quoteId, afterApproval: true }, orderBy: { createdAt: "desc" }, take: 20, select: REQUEST_FIELDS });
}

/** The customer's own list on /q ("See Your Change Requests"), newest first. */
export async function customerChangeRequests(quoteId: string) {
  return db.quoteChangeRequest.findMany({ where: { quoteId }, orderBy: { createdAt: "desc" }, take: 50, select: REQUEST_FIELDS });
}

/**
 * DripJobs' Confirm ("we're working on it") and Resolve (done, with a message the customer sees on the proposal). Each emails
 * the customer through messaging.ts (test mode and opt-outs apply); the email is a courtesy, so a blocked one doesn't undo
 * the change. Returns why it wasn't emailed, if it wasn't.
 */
export async function answerChangeRequest(actor: Actor, requestId: string, raw: { action: "confirm" | "resolve"; reply?: string }) {
  const r = await db.quoteChangeRequest.findUnique({ where: { id: requestId } });
  if (!r) throw new NotFoundError("Change request not found");
  const q = await load(actor, r.quoteId);
  const reply = z.string().trim().max(2000).parse(raw.reply ?? "");
  if (r.status === "resolved") throw new ValidationError("That change request is already resolved");
  if (raw.action === "confirm" && r.status !== "pending") throw new ValidationError("That change request is already confirmed");
  const now = new Date();
  await db.quoteChangeRequest.update({
    where: { id: r.id },
    data: raw.action === "confirm" ? { status: "confirmed", confirmedAt: now } : { status: "resolved", resolvedAt: now, reply, ...(r.confirmedAt ? {} : { confirmedAt: now }) },
  });
  const notEmailed = await emailRequestAnswer(q, r.request, raw.action, reply);
  await recordActivity(db, actor, { type: "quote_change_request_answered", jobId: q.jobId, quoteId: q.id, body: `Change request on ${q.number} ${raw.action === "confirm" ? "confirmed" : "resolved"}${reply ? `: ${reply}` : ""}${notEmailed ? ` (not emailed: ${notEmailed})` : " (customer emailed)"}` });
  return { notEmailed };
}

async function emailRequestAnswer(q: Awaited<ReturnType<typeof load>>, request: string, action: "confirm" | "resolve", reply: string): Promise<string | null> {
  const to = q.job.customer?.email;
  if (!to) return "The customer has no email address";
  const subjectLine = action === "confirm" ? `We're working on your change request (proposal ${q.number})` : `Your change request is resolved (proposal ${q.number})`;
  const lines = [
    `Hi ${q.job.customer?.name ?? ""},`.trim(),
    "",
    action === "confirm" ? `We got your change request for proposal ${q.number} and we're working on it.` : `Your change request for proposal ${q.number} is resolved.`,
    ...(reply ? ["", reply] : []),
    "",
    `You asked: "${request}"`,
    "",
    `See your proposal: ${q.link}`,
    "",
    q.company.name,
  ];
  try {
    await sendEmailAs(q.companyId, { to, subject: subjectLine, text: lines.join("\n") });
    return null;
  } catch (e) {
    if (e instanceof ValidationError) return e.message;
    console.error("[change request email]", e);
    return "The email didn't go through";
  }
}

/** Sending "Updated proposal" answers every open request made before approval (the proposal now has the changes). */
export async function resolveRequestsOnUpdate(quoteId: string) {
  await db.quoteChangeRequest.updateMany({ where: { quoteId, afterApproval: false, status: { not: "resolved" } }, data: { status: "resolved", resolvedAt: new Date() } });
}

export async function quoteFileByToken(token: string, fileId: string) {
  const q = await quoteByToken(token);
  const f = q?.files.find((x) => x.id === fileId && (x.shared || q.items.some((i) => i.fileIds.includes(x.id))));
  if (!q || !f) return null;
  return { file: f, blob: await getBlobStore().get(f.blobPath) };
}

export async function signatureImageByToken(token: string) {
  const q = await quoteByToken(token);
  if (!q?.signatureImagePath) return null;
  return getBlobStore().get(q.signatureImagePath);
}

export async function quoteSignatureImage(actor: Actor, id: string) {
  const q = await load(actor, id);
  return q.signatureImagePath ? getBlobStore().get(q.signatureImagePath) : null;
}

// ---------- archive, duplicate, delete ----------

export async function archiveQuote(actor: Actor, id: string) {
  const q = await load(actor, id);
  if (q.status === "accepted") throw new ValidationError("An approved proposal stays on the job");
  await db.$transaction(async (tx) => {
    await tx.quote.update({ where: { id }, data: { status: "archived" } });
    await recordActivity(tx, actor, { type: "quote_archived", jobId: q.jobId, quoteId: id, body: `Proposal ${q.number} archived` });
  });
}

/** A fresh draft with the same lines, packages, sections and settings (on the same job). */
export async function duplicateQuote(actor: Actor, id: string) {
  const q = await load(actor, id);
  return db.$transaction(async (tx) => {
    const copy = await tx.quote.create({
      data: {
        companyId: q.companyId,
        jobId: q.jobId,
        number: `${q.company.jobPrefix}-P-${await nextNumber(tx, `quote_${q.companyId}`)}`,
        token: randomToken(),
        displayName: q.displayName,
        salesperson: q.salesperson,
        discountCents: q.discountCents,
        discountBps: q.discountBps,
        discountLabel: q.discountLabel,
        ...(q.customTerms ? { customTerms: true, terms: q.terms } : {}),
        crewNote: q.crewNote,
        companyNote: q.companyNote,
        expiresOn: q.company.quoteExpiresDays > 0 ? plusDays(today(), q.company.quoteExpiresDays) : null,
        createdByName: nameOf(actor),
      },
    });
    await fill(tx, copy.id, snapshot(q));
    await recordActivity(tx, actor, { type: "quote_created", jobId: q.jobId, quoteId: copy.id, body: `Proposal ${copy.number} copied from ${q.number}` });
    return copy;
  });
}

export async function deleteQuote(actor: Actor, id: string) {
  const q = await load(actor, id);
  if (q.status !== "draft") throw new ValidationError("Only drafts can be deleted. Archive this one instead.");
  await db.$transaction(async (tx) => {
    await tx.quote.delete({ where: { id } });
    await recordActivity(tx, actor, { type: "quote_deleted", jobId: q.jobId, body: `Draft proposal ${q.number} deleted` });
  });
  for (const f of q.files) await getBlobStore().del(f.blobPath);
  return { jobId: q.jobId };
}

export async function quoteActivity(actor: Actor, id: string) {
  await load(actor, id);
  return db.activity.findMany({ where: { quoteId: id }, include: { user: { select: { name: true } } }, orderBy: { createdAt: "desc" }, take: 300 });
}

// ---------- proposal templates ----------

export async function saveAsTemplate(actor: Actor, id: string, name: string) {
  const n = z.string().trim().min(1, "Name the template").max(120).parse(name);
  const q = await load(actor, id);
  return db.quoteTemplate.create({ data: { companyId: q.companyId, name: n, data: snapshot(q) as unknown as Prisma.InputJsonValue } });
}

export async function listQuoteTemplates(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const rows = await db.quoteTemplate.findMany({ where: { companyId }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] });
  return rows.map((t) => {
    const data = templateData.parse(t.data);
    const deposit = data.depositBps ?? 0;
    const totals = quoteTotals({
      taxRateBps: data.taxRateBps ?? 0,
      depositBps: deposit,
      discountCents: 0,
      discountBps: 0,
      packages: data.packages.map((p) => ({ id: p.key, priceCents: p.priceCents, taxManual: p.taxManual })),
      items: data.items.map((i, n) => ({ ...i, id: String(n), packageId: i.packageKey })),
      milestones: [],
    });
    const withOptions = data.items.reduce((s, i) => s + (i.optional ? itemCents(i) : 0), 0);
    return { ...t, depositBps: deposit, totalCents: totals.totalCents, optionsCents: withOptions, lines: data.items.length, sections: data.sections.length };
  });
}

async function ownTemplate(actor: Actor, id: string) {
  const t = await db.quoteTemplate.findUnique({ where: { id } });
  if (!t || !canWorkIn(actor, t.companyId)) throw new NotFoundError("Template not found");
  return t;
}

export async function updateQuoteTemplate(actor: Actor, id: string, raw: { name: string; active: boolean; isDefault: boolean }) {
  const t = await ownTemplate(actor, id);
  const name = z.string().trim().min(1, "Name the template").max(120).parse(raw.name);
  await db.$transaction(async (tx) => {
    if (raw.isDefault) await tx.quoteTemplate.updateMany({ where: { companyId: t.companyId, isDefault: true }, data: { isDefault: false } });
    await tx.quoteTemplate.update({ where: { id }, data: { name, active: raw.active, isDefault: raw.isDefault && raw.active } });
  });
}

export async function deleteQuoteTemplate(actor: Actor, id: string) {
  await ownTemplate(actor, id);
  await db.quoteTemplate.delete({ where: { id } });
}

// ---------- products & services ----------

const catalogInput = z.object({ name: z.string().trim().min(1, "Give it a name").max(200), description: z.string().trim().max(20_000), unit: z.string().trim().max(20), unitCents: cents, taxable: z.boolean(), active: z.boolean(), kind: z.enum(["service", "product"]).default("service"), category: z.string().optional(), sku: z.string().trim().max(60, "Keep the SKU under 60 characters").optional(), manufacturer: z.string().trim().max(100).optional() });
export type CatalogInput = z.input<typeof catalogInput>;

export async function listCatalog(actor: Actor, companyId: string, opts: { all?: boolean; q?: string } = {}) {
  requireCompany(actor, companyId);
  const q = opts.q?.trim();
  return db.catalogItem.findMany({ where: { companyId, ...(opts.all ? {} : { active: true }), ...(q ? { name: { contains: q, mode: "insensitive" } } : {}) }, orderBy: { name: "asc" }, take: 2000 });
}

export async function saveCatalogItem(actor: Actor, companyId: string, id: string | null, raw: CatalogInput) {
  if (!isOwner(actor) && !canWorkIn(actor, companyId)) throw new ForbiddenError("Not allowed");
  await remodelCompany(actor, companyId);
  const parsed = catalogInput.parse(raw);
  const input = { ...parsed, unit: parsed.unit || "ea", ...(parsed.category === undefined ? {} : { category: await catalogCategoryValue(companyId, parsed.category) }) };
  if (input.sku) {
    const same = await db.catalogItem.findFirst({ where: { companyId, sku: { equals: input.sku, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) }, select: { name: true } });
    if (same) throw new ValidationError(`"${same.name}" already has that SKU`);
  }
  if (id) {
    const { count } = await db.catalogItem.updateMany({ where: { id, companyId }, data: input });
    if (!count) throw new NotFoundError("Item not found");
  } else await db.catalogItem.create({ data: { ...input, companyId } });
}

export async function deleteCatalogItem(actor: Actor, companyId: string, id: string) {
  requireCompany(actor, companyId);
  const { count } = await db.catalogItem.deleteMany({ where: { id, companyId } });
  if (!count) throw new NotFoundError("Item not found");
}

// ---------- settings ----------

export async function saveProposalSettings(actor: Actor, companyId: string, raw: { quoteTerms: string; quoteTaxBps: number; quoteDepositBps: number; quoteExpiresDays: number }) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change settings");
  await remodelCompany(actor, companyId);
  const input = z
    .object({ quoteTerms: z.string().trim().max(100_000), quoteTaxBps: bps("The tax rate"), quoteDepositBps: bps("The deposit"), quoteExpiresDays: z.number().int().min(0, "Days can't be negative").max(365, "Up to 365 days") })
    .parse(raw);
  await db.company.update({ where: { id: companyId }, data: input });
}

/** For the customer portal (reached by its private link): proposals this company sent the customer, newest first. */
export async function portalQuotes(companyId: string, customerId: string) {
  const rows = await db.quote.findMany({ where: { companyId, job: { customerId }, status: { in: ["sent", "accepted", "rejected"] } }, include, orderBy: { createdAt: "desc" } });
  return rows.map(view).map((q) => ({
    number: q.number,
    title: q.displayName || q.job.title,
    status: q.status,
    expired: q.expired,
    jobStatus: q.job.status,
    street: q.site?.street ?? "",
    totalCents: q.acceptedTotalCents ?? q.totals.totalCents,
    token: q.token,
    date: q.sentAt ?? q.createdAt,
  }));
}

/** People who can countersign this company's proposals: active owners and office staff who work in it. */
export async function countersigners(actor: Actor, companyId: string) {
  if (!canWorkIn(actor, companyId)) throw new NotFoundError("Company not found");
  const users = await db.user.findMany({ where: { active: true, role: { in: ["owner", "office"] } }, select: { id: true, name: true, email: true, role: true, companyIds: true }, orderBy: { name: "asc" } });
  return users.filter((u) => canWorkIn({ kind: "user", ...u }, companyId)).map((u) => ({ id: u.id, name: u.name || u.email }));
}

/** Add Multiple: several products / services from the catalog at once, each with its quantity. */
export async function addCatalogItems(actor: Actor, quoteId: string, raw: { picks: { catalogId: string; qty: number }[]; packageId: string | null; optional: boolean }) {
  const input = z
    .object({
      picks: z.array(z.object({ catalogId: z.string().min(1), qty: z.number().min(0, "Quantity can't be negative").max(1_000_000) })).min(1, "Pick at least one product or service").max(100),
      packageId: z.string().nullable(),
      optional: z.boolean(),
    })
    .parse(raw);
  return edit(actor, quoteId, `${input.picks.length} line${input.picks.length === 1 ? "" : "s"} added`, async (tx, q) => {
    if (input.packageId && !q.packages.some((p) => p.id === input.packageId)) throw new ValidationError("That package isn't on this proposal");
    const rows = await tx.catalogItem.findMany({ where: { companyId: q.companyId, id: { in: input.picks.map((p) => p.catalogId) } } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    let sortOrder = q.items.length ? Math.max(...q.items.map((i) => i.sortOrder)) + 1 : 0;
    for (const pick of input.picks) {
      const c = byId.get(pick.catalogId);
      if (!c) throw new NotFoundError("One of those products isn't in this company's list");
      await tx.quoteItem.create({ data: { quoteId, packageId: input.packageId, name: c.name, description: c.description, qty: pick.qty, unit: c.unit || "ea", unitCents: c.unitCents, taxable: c.taxable, kind: c.kind, optional: input.optional, sortOrder: sortOrder++ } });
    }
  });
}

/** The job address for this proposal: one of the customer's addresses, a new one, or back to the job's own (null). */
export async function setQuoteAddress(actor: Actor, quoteId: string, raw: { propertyId: string | null } | { street: string; unit?: string; city: string; state: string; zip: string }) {
  return edit(actor, quoteId, "Project address changed", async (tx, q) => {
    const customerId = q.job.customerId;
    if (!customerId) throw new ValidationError("This job has no customer to hold an address");
    let propertyId: string | null;
    if ("propertyId" in raw) {
      propertyId = raw.propertyId;
      if (propertyId) {
        const prop = await tx.property.findUnique({ where: { id: propertyId } });
        if (!prop || prop.customerId !== customerId) throw new ValidationError("Pick one of this customer's addresses");
      }
      if (propertyId === q.job.propertyId) propertyId = null;
    } else {
      const a = z
        .object({ street: z.string().trim().min(1, "Street is required").max(200), unit: z.string().trim().max(50).default(""), city: z.string().trim().min(1, "City is required").max(100), state: z.string().trim().min(2, "State is required").max(30), zip: z.string().trim().max(20) })
        .parse(raw);
      const prop = await tx.property.create({ data: { customerId, street: a.street, unit: a.unit || null, city: a.city, state: a.state.toUpperCase(), zip: a.zip || null } });
      propertyId = prop.id;
    }
    await tx.quote.update({ where: { id: quoteId }, data: { propertyId } });
  });
}

/** The customer's addresses, for the builder's "Project address" picker. */
export async function quoteAddressChoices(actor: Actor, quoteId: string) {
  const q = await load(actor, quoteId);
  if (!q.job.customerId) return [];
  return db.property.findMany({ where: { customerId: q.job.customerId }, orderBy: { createdAt: "asc" }, select: { id: true, street: true, unit: true, city: true, state: true, zip: true } });
}
