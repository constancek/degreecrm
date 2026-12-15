// The customer record both companies share: contacts, addresses, equipment, and everything done for them.
// People only see customers (and only that company's history) for companies they work in.

import { z } from "zod";
import { db } from "@/lib/db";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { isYmd } from "@/lib/ymd";
import { invoiceSums } from "@/lib/invoice-labels";
import type { Prisma } from "@/generated/prisma/client";
import { CONTACT_KINDS } from "@/lib/customer-source";
import { ForbiddenError, NotFoundError, ValidationError, canWorkIn, isOwner, runsService, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { listCompanies } from "./companies";
import { findOrCreateProperty } from "./leads";

const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);
const NEW_CUSTOMER: Prisma.CustomerWhereInput = { leads: { none: {} }, jobs: { none: {} } };

async function visible(actor: Actor): Promise<Prisma.CustomerWhereInput> {
  if (isOwner(actor)) return {};
  const companies = await listCompanies(actor);
  // Techs use the visit screens instead.
  if (!companies.length) throw new ForbiddenError("Office only");
  return { OR: [NEW_CUSTOMER, { jobs: { some: { companyId: { in: companies.map((c) => c.id) } } } }, ...(runsService(actor) ? [{ leads: { some: {} } }] : [])] };
}

export type CustomerListOptions = {
  companyKind: "service" | "remodel";
  companyId: string;
  q?: string;
  tag?: string;
  /** Contact type (homeowner, builder, company, other). */
  kind?: string;
  source?: string;
  ownerId?: string;
  /** Archived contacts too. */
  archived?: boolean;
  /** "Show Business": only contacts that belong to a business. */
  withBusiness?: boolean;
  /** Only these (bulk export). */
  ids?: string[];
  /** Status filter (lib/auto-messages.ts CONTACT_STATUSES). "inactive" = archived only. */
  status?: string;
};

/** Where clause for the contact list's Status filter. */
async function statusWhere(status: string | undefined): Promise<Prisma.CustomerWhereInput> {
  switch (status) {
    case "active":
      return { archivedAt: null };
    case "inactive":
      return { archivedAt: { not: null } };
    case "invalid_email": {
      const rows = await db.$queryRaw<{ id: string }[]>`SELECT id FROM "Customer" WHERE coalesce(email, '') <> '' AND trim(email) !~ '^[^[:space:]@]+@[^[:space:]@]+\\.[^[:space:]@]{2,}$'`;
      return { id: { in: rows.map((r) => r.id) } };
    }
    case "invalid_phone": {
      const rows = await db.$queryRaw<{ id: string }[]>`SELECT id FROM "Customer" WHERE coalesce(phone, '') <> '' AND trim(phone) !~ '^\\+1[0-9]{10}$'`;
      return { id: { in: rows.map((r) => r.id) } };
    }
    case "blasts_off":
      return { blastsOff: true };
    case "drips_off":
      return { dripsOff: true };
    case "reminders_off":
      return { remindersOff: true };
    case "email_off":
      return { emailOptOut: true };
    case "sms_off":
      return { smsOptOut: true };
    case "email_suppressed":
      return { emailSuppressed: true };
    default:
      return {};
  }
}

function kindWhere(kind: string): Prisma.CustomerWhereInput {
  if (!(CONTACT_KINDS as readonly string[]).includes(kind)) return {};
  if (kind === "homeowner") return { OR: [{ contactKind: "homeowner" }, { contactKind: "", type: "residential" }] };
  if (kind === "company") return { OR: [{ contactKind: "company" }, { contactKind: "", type: "commercial" }] };
  return { contactKind: kind };
}

/** The contact list's where clause (list, export, blast audiences). */
export async function customerWhere(actor: Actor, opts: CustomerListOptions): Promise<Prisma.CustomerWhereInput> {
  const q = opts.q?.trim();
  const has = (s: string) => ({ contains: s, mode: "insensitive" as const });
  const digits = q?.replace(/\D/g, "") ?? "";
  const mine: Prisma.CustomerWhereInput =
    opts.companyKind === "service" ? { OR: [NEW_CUSTOMER, { leads: { some: {} } }, { jobs: { some: { companyId: opts.companyId } } }] } : { OR: [NEW_CUSTOMER, { jobs: { some: { companyId: opts.companyId } } }] };
  return {
      AND: [
        await visible(actor),
        mine,
        opts.archived || opts.status === "inactive" ? {} : { archivedAt: null },
        await statusWhere(opts.status),
        opts.withBusiness ? { businessId: { not: null } } : {},
        opts.ids ? { id: { in: opts.ids } } : {},
        opts.tag ? { tags: { has: opts.tag } } : {},
        opts.kind ? kindWhere(opts.kind) : {},
        opts.source ? { leadSource: { equals: opts.source, mode: "insensitive" as const } } : {},
        opts.ownerId ? { ownerId: opts.ownerId } : {},
        q
          ? {
              OR: [
                { name: has(q) },
                { email: has(q) },
                { properties: { some: { street: has(q) } } },
                { contacts: { some: { name: has(q) } } },
                { channels: { some: { value: has(q) } } },
                { business: { OR: [{ legalName: has(q) }, { dba: has(q) }] } },
                ...(digits.length >= 4 ? [{ phone: { contains: digits } }, { contacts: { some: { phone: { contains: digits } } } }, { channels: { some: { value: { contains: digits } } } }] : []),
              ],
            }
          : {},
      ],
  };
}

export async function listCustomers(actor: Actor, opts: CustomerListOptions) {
  return db.customer.findMany({
    where: await customerWhere(actor, opts),
    include: {
      properties: { orderBy: { createdAt: "asc" }, take: 1 },
      _count: { select: { properties: true } },
      owner: { select: { id: true, name: true } },
      business: { select: { id: true, legalName: true, dba: true, companyId: true } },
    },
    orderBy: { name: "asc" },
    take: 300,
  });
}

/** What each of these customers owes one company today: the balance of its sent invoices. */
export async function customerBalances(actor: Actor, companyId: string, customerIds: string[], today: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!canWorkIn(actor, companyId) || !customerIds.length) return out;
  const invoices = await db.invoice.findMany({
    where: { companyId, status: "sent", job: { customerId: { in: customerIds } } },
    include: { items: true, payments: true, adjustments: true, job: { select: { customerId: true } } },
  });
  for (const inv of invoices) {
    const id = inv.job.customerId!;
    out.set(id, (out.get(id) ?? 0) + Math.max(0, invoiceSums(inv, today).balanceCents));
  }
  return out;
}

/** Lead sources to filter the contact list by: the ones in use, plus the company's list from Settings. */
export async function contactSources(actor: Actor, companyId: string) {
  const [used, named] = await Promise.all([
    db.customer.findMany({ where: { AND: [await visible(actor), { leadSource: { not: "" } }] }, distinct: ["leadSource"], select: { leadSource: true }, take: 200 }),
    db.leadSourceName.findMany({ where: { companyId, active: true }, select: { name: true } }),
  ]);
  return [...new Set([...used.map((u) => u.leadSource), ...named.map((n) => n.name)])].sort((a, b) => a.localeCompare(b));
}

/** People a contact can belong to as their deal owner / salesperson: the owner and office staff. */
export async function contactOwners(actor: Actor) {
  await visible(actor);
  return db.user.findMany({ where: { active: true, role: { in: ["owner", "office"] } }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

/** Archive (hide from the contact list) or bring back. Nothing else about them changes. */
export async function setCustomersArchived(actor: Actor, ids: string[], archived: boolean) {
  const where = await visible(actor);
  const found = await db.customer.findMany({ where: { AND: [{ id: { in: ids } }, where] }, select: { id: true } });
  if (!found.length) throw new ValidationError("Pick at least one contact");
  return db.$transaction(async (tx) => {
    await tx.customer.updateMany({ where: { id: { in: found.map((f) => f.id) } }, data: { archivedAt: archived ? new Date() : null } });
    for (const f of found) await recordActivity(tx, actor, { type: "customer_edited", customerId: f.id, body: archived ? "Archived" : "Brought back from the archive" });
    return found.length;
  });
}

export async function getCustomer(actor: Actor, id: string) {
  const customer = await db.customer.findFirst({
    where: { AND: [{ id }, await visible(actor)] },
    include: {
      contacts: { orderBy: { createdAt: "asc" } },
      channels: { orderBy: { createdAt: "asc" } },
      owner: { select: { id: true, name: true } },
      business: { select: { id: true, legalName: true, dba: true, companyId: true } },
      properties: { orderBy: { createdAt: "asc" }, include: { equipment: { orderBy: [{ removed: "asc" }, { createdAt: "asc" }] } } },
    },
  });
  if (!customer) throw new NotFoundError("Customer not found");
  return customer;
}
export type CustomerRecord = Awaited<ReturnType<typeof getCustomer>>;

/** Leads and jobs for this customer, limited to the companies this person works in. */
export async function customerHistory(actor: Actor, id: string) {
  await getCustomer(actor, id);
  const companyIds = (await listCompanies(actor)).map((c) => c.id);
  const service = runsService(actor);
  const [leads, jobs, activity] = await Promise.all([
    service ? db.lead.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 100 }) : [],
    db.job.findMany({ where: { companyId: { in: companyIds }, OR: [{ customerId: id }, { lead: { customerId: id } }] }, include: { company: { select: { shortName: true } } }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.activity.findMany({ where: { customerId: id }, orderBy: { createdAt: "desc" }, take: 30, include: { user: { select: { name: true } } } }),
  ]);
  return { leads, jobs, activity };
}

/**
 * Summary card on the customer page: everything received from them (job payments, invoice payments, plan bills) and
 * what they owe today (finished Degree jobs with a balance, sent invoices, plan bills that are due), across the
 * companies this person works in.
 */
export async function customerMoney(actor: Actor, id: string, today: string) {
  await getCustomer(actor, id);
  const companyIds = (await listCompanies(actor)).map((c) => c.id);
  const [jobs, bills] = await Promise.all([
    db.job.findMany({
      where: { companyId: { in: companyIds }, status: { not: "cancelled" }, OR: [{ customerId: id }, { lead: { customerId: id } }] },
      include: { payments: { where: { status: "succeeded" } }, invoices: { include: { items: true, payments: true, adjustments: true } } },
    }),
    runsService(actor) ? db.planBill.findMany({ where: { plan: { customerId: id } } }) : Promise.resolve([]),
  ]);
  let paidCents = 0;
  let owedCents = 0;
  let unpaidInvoices = 0;
  for (const j of jobs) {
    const jobPaid = j.payments.reduce((s, p) => s + p.amountCents, 0);
    paidCents += jobPaid;
    if (j.leadId && ["completed", "invoiced"].includes(j.status)) owedCents += Math.max(0, j.totalCents - jobPaid);
    for (const inv of j.invoices) {
      const sums = invoiceSums(inv, today);
      paidCents += sums.paidCents;
      if (inv.status === "sent") owedCents += Math.max(0, sums.balanceCents);
      if (inv.status === "sent" && sums.balanceCents > 0) unpaidInvoices++;
    }
  }
  for (const b of bills) {
    if (b.paidOn) paidCents += b.amountCents;
    else if (b.dueOn <= today) owedCents += b.amountCents;
  }
  return { paidCents, owedCents, unpaidInvoices };
}

const contactFields = { phone: z.string().trim().max(40), email: z.string().trim().max(200) };
/** Blank is fine; something typed that isn't a phone or email is not. */
function reach(i: { phone: string; email: string }) {
  const phone = normalizePhone(i.phone);
  const email = normalizeEmail(i.email);
  if (i.phone && !phone) throw new ValidationError("Phone number doesn't look like a US number");
  if (i.email && !email) throw new ValidationError("Email address doesn't look right");
  return { phone, email };
}

const customerInput = z
  .object({
    name: z.string().trim().min(1, "Enter a name").max(200),
    ...contactFields,
    type: z.enum(["residential", "commercial"]),
    notes: z.string().trim().max(10_000),
    tags: z.string().max(500),
    billTo: z.string().trim().max(500),
    referredBy: z.string().trim().max(200),
    doNotService: z.boolean(),
    doNotServiceReason: z.string().trim().max(500),
    // Left out = unchanged (callers that don't show these fields).
    contactKind: z.enum(["", ...CONTACT_KINDS]).optional(),
    leadSource: z.string().trim().max(200).optional(),
    ownerId: z.string().trim().max(60).optional(),
    website: z.string().trim().max(300).optional(),
    fax: z.string().trim().max(40).optional(),
    emailLabel: z.string().trim().max(40).optional(),
    phoneLabel: z.string().trim().max(40).optional(),
  })
  .transform((v) => ({ ...v, tags: [...new Map(v.tags.split(",").map((t) => t.trim().slice(0, 40)).filter(Boolean).map((t) => [t.toLowerCase(), t])).values()].slice(0, 20) }));
export type CustomerInput = z.input<typeof customerInput>;

async function columns(raw: CustomerInput, selfId?: string) {
  const input = customerInput.parse(raw);
  const { phone, email } = reach(input);
  if (phone) {
    const other = await db.customer.findFirst({ where: { phone, ...(selfId ? { id: { not: selfId } } : {}) } });
    if (other) throw new ValidationError(`That phone number already belongs to ${other.name}`);
  }
  if (input.ownerId) {
    const owner = await db.user.findFirst({ where: { id: input.ownerId, active: true, role: { in: ["owner", "office"] } } });
    if (!owner) throw new ValidationError("Pick a salesperson from the list");
  }
  if (input.website && !/^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(input.website)) throw new ValidationError("The website doesn't look like a web address");
  return {
    ...input,
    ownerId: input.ownerId === undefined ? undefined : input.ownerId || null,
    phone,
    email,
    notes: input.notes || null,
    doNotServiceReason: input.doNotService ? input.doNotServiceReason : "",
  };
}

export async function createCustomer(actor: Actor, raw: CustomerInput) {
  await visible(actor);
  const data = await columns(raw);
  return db.$transaction(async (tx) => {
    const customer = await tx.customer.create({ data });
    await recordActivity(tx, actor, { type: "customer_created", customerId: customer.id, body: "Customer added" });
    return customer;
  });
}

export async function updateCustomer(actor: Actor, id: string, raw: CustomerInput) {
  const before = await getCustomer(actor, id);
  const data = await columns(raw, id);
  return db.$transaction(async (tx) => {
    const customer = await tx.customer.update({ where: { id }, data });
    const flag = data.doNotService !== before.doNotService ? (data.doNotService ? `Marked do not service${data.doNotServiceReason ? `: ${data.doNotServiceReason}` : ""}` : "Do not service removed") : "Details edited";
    await recordActivity(tx, actor, { type: "customer_edited", customerId: id, body: flag });
    return customer;
  });
}

/** Staff can't start new work for a customer marked do not service. Website requests still arrive, for a person to handle. */
export async function checkServiceable(actor: Actor, customerId: string) {
  if (actor.kind !== "user") return;
  const c = await db.customer.findUnique({ where: { id: customerId } });
  if (c?.doNotService) throw new ValidationError(`${c.name} is marked do not service${c.doNotServiceReason ? ` (${c.doNotServiceReason})` : ""}. Change that on their customer page first.`);
}

/** Only a customer nothing was ever done for. */
export async function deleteCustomer(actor: Actor, id: string) {
  const c = await getCustomer(actor, id);
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can delete a customer");
  const counts = await db.customer.findUniqueOrThrow({ where: { id }, select: { _count: { select: { leads: true, jobs: true, plans: true, messages: true } } } });
  if (Object.values(counts._count).some((n) => n > 0)) throw new ValidationError(`${c.name} has history (leads, jobs, plans or texts), so they can't be deleted`);
  await db.customer.delete({ where: { id } });
}

const contactInput = z.object({ name: z.string().trim().min(1, "Enter a name").max(200), label: z.string().trim().max(80), ...contactFields });
export async function addContact(actor: Actor, customerId: string, raw: z.input<typeof contactInput>) {
  await getCustomer(actor, customerId);
  const input = contactInput.parse(raw);
  const to = reach(input);
  if (!to.phone && !to.email) throw new ValidationError("Add a phone number or an email");
  return db.customerContact.create({ data: { customerId, name: input.name, label: input.label, ...to } });
}
export async function deleteContact(actor: Actor, id: string) {
  const c = await db.customerContact.findUnique({ where: { id } });
  if (!c) throw new NotFoundError("Contact not found");
  await getCustomer(actor, c.customerId);
  await db.customerContact.delete({ where: { id } });
}

const channelInput = z.object({ kind: z.enum(["email", "phone"]), value: z.string().trim().min(1, "Enter it").max(200), label: z.string().trim().max(40) });
/** Another email or phone number for this customer, with a label ("Work", "Mobile"). */
export async function addChannel(actor: Actor, customerId: string, raw: z.input<typeof channelInput>) {
  const c = await getCustomer(actor, customerId);
  const i = channelInput.parse(raw);
  const value = i.kind === "phone" ? normalizePhone(i.value) : normalizeEmail(i.value);
  if (!value) throw new ValidationError(i.kind === "phone" ? "Phone number doesn't look like a US number" : "Email address doesn't look right");
  if (value === (i.kind === "phone" ? c.phone : c.email) || c.channels.some((x) => x.value === value)) throw new ValidationError(`${c.name} already has that ${i.kind === "phone" ? "number" : "email"}`);
  if (c.channels.length >= 20) throw new ValidationError("That's plenty: remove one first");
  return db.$transaction(async (tx) => {
    const row = await tx.customerChannel.create({ data: { customerId, kind: i.kind, value, label: i.label } });
    await recordActivity(tx, actor, { type: "customer_edited", customerId, body: `Added ${i.kind === "phone" ? "a phone number" : "an email"}${i.label ? ` (${i.label})` : ""}` });
    return row;
  });
}
export async function removeChannel(actor: Actor, id: string) {
  const ch = await db.customerChannel.findUnique({ where: { id } });
  if (!ch) throw new NotFoundError("Not found");
  await getCustomer(actor, ch.customerId);
  await db.customerChannel.delete({ where: { id } });
}

const addressInput = z.object({ label: z.string().trim().max(40).optional(), street: z.string().trim().min(1, "Enter the street address").max(200), unit: z.string().trim().max(50), city: z.string().trim().max(100), state: z.string().trim().max(2), zip: z.string().trim().max(10), notes: z.string().trim().max(2000) });
export async function addAddress(actor: Actor, customerId: string, raw: z.input<typeof addressInput>) {
  await getCustomer(actor, customerId);
  const i = addressInput.parse(raw);
  return db.$transaction(async (tx) => {
    const p = await findOrCreateProperty(tx, customerId, { street: i.street, unit: i.unit || undefined, city: i.city || undefined, state: i.state || undefined, zip: i.zip || undefined, notes: i.notes || undefined, county: undefined, lat: undefined, lng: undefined });
    return i.label ? tx.property.update({ where: { id: p.id }, data: { label: i.label } }) : p;
  });
}

/** An address's label ("Home", "Rental"). */
export async function labelAddress(actor: Actor, propertyId: string, label: string) {
  const p = await db.property.findUnique({ where: { id: propertyId } });
  if (!p) throw new NotFoundError("Address not found");
  await getCustomer(actor, p.customerId);
  return db.property.update({ where: { id: propertyId }, data: { label: z.string().trim().max(40).parse(label) } });
}

// ---- Equipment ---------------------------------------------------------------------------

/** Office staff through the customer; a tech only at addresses they have a visit to. */
async function canTouchProperty(actor: Actor, propertyId: string) {
  const p = await db.property.findUnique({ where: { id: propertyId } });
  if (!p) throw new NotFoundError("Address not found");
  if (actor.kind === "user" && actor.role === "tech") {
    const visit = await db.visit.findFirst({ where: { techId: actor.id, status: { not: "cancelled" }, lead: { propertyId } } });
    if (!visit) throw new NotFoundError("Address not found");
  } else await getCustomer(actor, p.customerId);
  return p;
}

const optionalDate = z.string().trim().refine((v) => !v || isYmd(v), "Check the date").transform((v) => v || null);
const equipmentInput = z.object({
  kind: z.string().trim().min(1, "Enter what it is").max(80),
  make: z.string().trim().max(80),
  model: z.string().trim().max(80),
  serial: z.string().trim().max(80),
  location: z.string().trim().max(80),
  installedOn: optionalDate,
  lastServicedOn: optionalDate,
  warrantyUntil: optionalDate,
  notes: z.string().trim().max(2000),
  removed: z.boolean(),
});
export type EquipmentInput = z.input<typeof equipmentInput>;

export async function listEquipment(actor: Actor, propertyId: string) {
  await canTouchProperty(actor, propertyId);
  return db.equipment.findMany({ where: { propertyId }, orderBy: [{ removed: "asc" }, { createdAt: "asc" }] });
}

export async function saveEquipment(actor: Actor, where: { propertyId: string; id?: string }, raw: EquipmentInput) {
  const data = equipmentInput.parse(raw);
  const p = await canTouchProperty(actor, where.propertyId);
  return db.$transaction(async (tx) => {
    if (where.id) {
      const { count } = await tx.equipment.updateMany({ where: { id: where.id, propertyId: where.propertyId }, data });
      if (!count) throw new NotFoundError("Equipment not found");
    } else await tx.equipment.create({ data: { ...data, propertyId: where.propertyId, addedByName: nameOf(actor) } });
    await recordActivity(tx, actor, { type: "equipment_saved", customerId: p.customerId, body: `${where.id ? "Updated" : "Added"} ${[data.make, data.kind].filter(Boolean).join(" ")} at ${p.street}` });
  });
}
