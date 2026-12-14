// The customer record both companies share: contacts, addresses, equipment, and everything done for them.
// People only see customers (and only that company's history) for companies they work in.

import { z } from "zod";
import { db } from "@/lib/db";
import { normalizeEmail, normalizePhone } from "@/lib/phone";
import { isYmd } from "@/lib/ymd";
import { invoiceSums } from "@/lib/invoice-labels";
import type { Prisma } from "@/generated/prisma/client";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, runsService, type Actor } from "./actor";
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

export async function listCustomers(actor: Actor, opts: { companyKind: "service" | "remodel"; companyId: string; q?: string; tag?: string }) {
  const q = opts.q?.trim();
  const has = (s: string) => ({ contains: s, mode: "insensitive" as const });
  const digits = q?.replace(/\D/g, "") ?? "";
  const mine: Prisma.CustomerWhereInput =
    opts.companyKind === "service" ? { OR: [NEW_CUSTOMER, { leads: { some: {} } }, { jobs: { some: { companyId: opts.companyId } } }] } : { OR: [NEW_CUSTOMER, { jobs: { some: { companyId: opts.companyId } } }] };
  return db.customer.findMany({
    where: {
      AND: [
        await visible(actor),
        mine,
        opts.tag ? { tags: { has: opts.tag } } : {},
        q
          ? {
              OR: [
                { name: has(q) },
                { email: has(q) },
                { properties: { some: { street: has(q) } } },
                { contacts: { some: { name: has(q) } } },
                ...(digits.length >= 4 ? [{ phone: { contains: digits } }, { contacts: { some: { phone: { contains: digits } } } }] : []),
              ],
            }
          : {},
      ],
    },
    include: { properties: { orderBy: { createdAt: "asc" }, take: 1 }, _count: { select: { properties: true } } },
    orderBy: { name: "asc" },
    take: 300,
  });
}

export async function getCustomer(actor: Actor, id: string) {
  const customer = await db.customer.findFirst({
    where: { AND: [{ id }, await visible(actor)] },
    include: {
      contacts: { orderBy: { createdAt: "asc" } },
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
  return { ...input, phone, email, notes: input.notes || null, doNotServiceReason: input.doNotService ? input.doNotServiceReason : "" };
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

const addressInput = z.object({ street: z.string().trim().min(1, "Enter the street address").max(200), unit: z.string().trim().max(50), city: z.string().trim().max(100), state: z.string().trim().max(2), zip: z.string().trim().max(10), notes: z.string().trim().max(2000) });
export async function addAddress(actor: Actor, customerId: string, raw: z.input<typeof addressInput>) {
  await getCustomer(actor, customerId);
  const i = addressInput.parse(raw);
  return db.$transaction((tx) => findOrCreateProperty(tx, customerId, { street: i.street, unit: i.unit || undefined, city: i.city || undefined, state: i.state || undefined, zip: i.zip || undefined, notes: i.notes || undefined, county: undefined, lat: undefined, lng: undefined }));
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
