// Businesses: a commercial account of one company (legal name, DBA, industry, address, billing) with several contacts.
// Contacts are ordinary customers with `businessId`; one of them can be the primary contact.

import { z } from "zod";
import { db } from "@/lib/db";
import { INDUSTRIES } from "@/lib/business-industries";
import { invoiceSums } from "@/lib/invoice-labels";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import type { Prisma } from "@/generated/prisma/client";
import { NotFoundError, ValidationError, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { requireCompany } from "./companies";
import { createCustomer, getCustomer } from "./customers";

export { INDUSTRIES };

const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);

/** The name customers see: the DBA when it's set and switched on, else the legal name. */
export function businessName(b: { legalName: string; dba: string; showDba: boolean }) {
  return b.showDba && b.dba ? b.dba : b.legalName;
}

const contactSelect = { id: true, name: true, email: true, phone: true } as const;

export async function listBusinesses(actor: Actor, companyId: string, opts: { q?: string; industry?: string; archived?: boolean; ids?: string[] } = {}) {
  requireCompany(actor, companyId);
  const q = opts.q?.trim();
  const has = (s: string) => ({ contains: s, mode: "insensitive" as const });
  const where: Prisma.BusinessWhereInput = {
    companyId,
    ...(opts.archived ? {} : { archivedAt: null }),
    ...(opts.industry ? { industry: opts.industry } : {}),
    ...(opts.ids ? { id: { in: opts.ids } } : {}),
    ...(q ? { OR: [{ legalName: has(q) }, { dba: has(q) }, { email: has(q) }, { city: has(q) }, { street: has(q) }, { contacts: { some: { name: has(q) } } }] } : {}),
  };
  return db.business.findMany({ where, include: { primaryContact: { select: contactSelect }, _count: { select: { contacts: true } } }, orderBy: { legalName: "asc" }, take: 500 });
}

/** Each business's balance: what its contacts owe this company on sent invoices. */
export async function businessBalances(actor: Actor, companyId: string, businessIds: string[], today: string) {
  requireCompany(actor, companyId);
  const out = new Map<string, number>();
  if (!businessIds.length) return out;
  const invoices = await db.invoice.findMany({
    where: { companyId, status: "sent", job: { customer: { businessId: { in: businessIds } } } },
    include: { items: true, payments: true, adjustments: true, job: { select: { customer: { select: { businessId: true } } } } },
  });
  for (const inv of invoices) {
    const id = inv.job.customer!.businessId!;
    out.set(id, (out.get(id) ?? 0) + Math.max(0, invoiceSums(inv, today).balanceCents));
  }
  return out;
}

export async function getBusiness(actor: Actor, id: string) {
  const b = await db.business.findUnique({
    where: { id },
    include: { primaryContact: { select: contactSelect }, contacts: { select: { ...contactSelect, archivedAt: true }, orderBy: { name: "asc" } } },
  });
  if (!b) throw new NotFoundError("Business not found");
  requireCompany(actor, b.companyId);
  return b;
}
export type BusinessRecord = Awaited<ReturnType<typeof getBusiness>>;

const text = (max: number) => z.string().trim().max(max);
const businessInput = z.object({
  legalName: z.string().trim().min(1, "Enter the legal name").max(200),
  dba: text(200),
  showDba: z.boolean(),
  industry: text(80),
  email: text(200),
  phone: text(40),
  street: text(200),
  unit: text(50),
  city: text(100),
  state: text(2),
  zip: text(10),
  billingSame: z.boolean(),
  billStreet: text(200),
  billUnit: text(50),
  billCity: text(100),
  billState: text(2),
  billZip: text(10),
  notes: text(5000),
  /** none | existing | new */
  contactMode: z.enum(["none", "existing", "new", "keep"]).default("keep"),
  contactId: text(60).default(""),
  contactName: text(200).default(""),
  contactEmail: text(200).default(""),
  contactPhone: text(40).default(""),
});
export type BusinessInput = z.input<typeof businessInput>;

function columns(i: z.output<typeof businessInput>) {
  const phone = normalizePhone(i.phone);
  const email = normalizeEmail(i.email);
  if (i.phone && !phone) throw new ValidationError("Business phone doesn't look like a US number");
  if (i.email && !email) throw new ValidationError("Business email doesn't look right");
  if (i.industry && !(INDUSTRIES as readonly string[]).includes(i.industry)) throw new ValidationError("Pick an industry from the list");
  const bill = i.billingSame ? { billStreet: "", billUnit: "", billCity: "", billState: "", billZip: "" } : { billStreet: i.billStreet, billUnit: i.billUnit, billCity: i.billCity, billState: i.billState.toUpperCase(), billZip: i.billZip };
  if (!i.billingSame && !i.billStreet) throw new ValidationError("Enter the billing street, or switch on Same as address");
  return { legalName: i.legalName, dba: i.dba, showDba: i.showDba, industry: i.industry, email, phone, street: i.street, unit: i.unit, city: i.city, state: i.state.toUpperCase(), zip: i.zip, billingSame: i.billingSame, ...bill, notes: i.notes };
}

/** The primary contact as the form asks: an existing customer, a new one, nobody, or unchanged. */
async function primaryFrom(actor: Actor, i: z.output<typeof businessInput>): Promise<string | null | undefined> {
  if (i.contactMode === "keep") return undefined;
  if (i.contactMode === "none") return null;
  if (i.contactMode === "existing") {
    if (!i.contactId) throw new ValidationError("Pick the contact");
    return (await getCustomer(actor, i.contactId)).id;
  }
  if (!i.contactName) throw new ValidationError("Enter the contact's name");
  const c = await createCustomer(actor, { name: i.contactName, phone: i.contactPhone, email: i.contactEmail, type: "commercial", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "", contactKind: "company" });
  return c.id;
}

export async function createBusiness(actor: Actor, companyId: string, raw: BusinessInput) {
  requireCompany(actor, companyId);
  const i = businessInput.parse(raw);
  const data = columns(i);
  const primaryContactId = (await primaryFrom(actor, i)) ?? null;
  return db.$transaction(async (tx) => {
    const b = await tx.business.create({ data: { ...data, companyId, primaryContactId, createdByName: nameOf(actor) } });
    if (primaryContactId) {
      await tx.customer.update({ where: { id: primaryContactId }, data: { businessId: b.id } });
      await recordActivity(tx, actor, { type: "customer_edited", customerId: primaryContactId, body: `Primary contact of ${data.legalName}` });
    }
    return b;
  });
}

export async function updateBusiness(actor: Actor, id: string, raw: BusinessInput) {
  const before = await getBusiness(actor, id);
  const i = businessInput.parse(raw);
  const data = columns(i);
  const primary = await primaryFrom(actor, i);
  return db.$transaction(async (tx) => {
    const b = await tx.business.update({ where: { id }, data: { ...data, ...(primary !== undefined ? { primaryContactId: primary } : {}) } });
    if (primary && primary !== before.primaryContactId) await tx.customer.update({ where: { id: primary }, data: { businessId: id } });
    return b;
  });
}

export async function setBusinessesArchived(actor: Actor, companyId: string, ids: string[], archived: boolean) {
  requireCompany(actor, companyId);
  const { count } = await db.business.updateMany({ where: { companyId, id: { in: ids } }, data: { archivedAt: archived ? new Date() : null } });
  if (!count) throw new ValidationError("Pick at least one business");
  return count;
}

/** Make a customer one of this business's contacts (they leave any other business). */
export async function addBusinessContact(actor: Actor, businessId: string, customerId: string) {
  const b = await getBusiness(actor, businessId);
  const c = await getCustomer(actor, customerId);
  return db.$transaction(async (tx) => {
    await tx.customer.update({ where: { id: c.id }, data: { businessId } });
    if (!b.primaryContactId) await tx.business.update({ where: { id: businessId }, data: { primaryContactId: c.id } });
    await recordActivity(tx, actor, { type: "customer_edited", customerId: c.id, body: `Contact of ${b.legalName}` });
  });
}

export async function newBusinessContact(actor: Actor, businessId: string, raw: { name: string; email: string; phone: string }) {
  const b = await getBusiness(actor, businessId);
  const c = await createCustomer(actor, { name: raw.name, phone: raw.phone, email: raw.email, type: "commercial", notes: "", tags: "", billTo: "", referredBy: "", doNotService: false, doNotServiceReason: "", contactKind: "company" });
  await addBusinessContact(actor, b.id, c.id);
  return c;
}

export async function removeBusinessContact(actor: Actor, businessId: string, customerId: string) {
  const b = await getBusiness(actor, businessId);
  if (!b.contacts.some((c) => c.id === customerId)) throw new NotFoundError("Not a contact of this business");
  return db.$transaction(async (tx) => {
    await tx.customer.update({ where: { id: customerId }, data: { businessId: null } });
    if (b.primaryContactId === customerId) await tx.business.update({ where: { id: businessId }, data: { primaryContactId: null } });
    await recordActivity(tx, actor, { type: "customer_edited", customerId, body: `No longer a contact of ${b.legalName}` });
  });
}

export async function setPrimaryContact(actor: Actor, businessId: string, customerId: string) {
  const b = await getBusiness(actor, businessId);
  if (!b.contacts.some((c) => c.id === customerId)) throw new NotFoundError("Not a contact of this business");
  await db.business.update({ where: { id: businessId }, data: { primaryContactId: customerId } });
}

/** CSV rows for Export. */
export async function businessExportRows(actor: Actor, companyId: string, opts: Parameters<typeof listBusinesses>[2], today: string) {
  const rows = await listBusinesses(actor, companyId, opts);
  const bal = await businessBalances(actor, companyId, rows.map((r) => r.id), today);
  const addr = (s: string, u: string, c: string, st: string, z: string) => [[s, u].filter(Boolean).join(" "), c, [st, z].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  return [
    ["Business", "DBA", "Industry", "Email", "Phone", "Address", "Billing address", "Primary contact", "Contact phone", "Contact email", "Contacts", "Balance", "Created", "Archived"],
    ...rows.map((b) => [
      b.legalName,
      b.dba,
      b.industry,
      b.email ?? "",
      b.phone ?? "",
      addr(b.street, b.unit, b.city, b.state, b.zip),
      b.billingSame ? "Same as address" : addr(b.billStreet, b.billUnit, b.billCity, b.billState, b.billZip),
      b.primaryContact?.name ?? "",
      b.primaryContact?.phone ?? "",
      b.primaryContact?.email ?? "",
      String(b._count.contacts),
      ((bal.get(b.id) ?? 0) / 100).toFixed(2),
      b.createdAt.toISOString().slice(0, 10),
      b.archivedAt ? "Yes" : "",
    ]),
  ];
}
