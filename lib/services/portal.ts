// Bulldog customer portal (DripJobs-style): one private link per customer and company, listing the proposals, change
// orders and invoices that company sent them, each linking to its own page. The office opens or turns off the link;
// nothing is sent from here (the office copies the link and shares it themselves).

import { db } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { clientUrl } from "@/lib/env";
import { invoiceSums } from "@/lib/invoice-labels";
import { NotFoundError, ValidationError, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { portalChangeOrders } from "./change-orders";
import { requireCompany } from "./companies";
import { easternYmd } from "./dispatch";
import { portalQuotes } from "./quotes";

export const portalLink = (token: string) => `${clientUrl()}/portal/${token}`;

async function check(actor: Actor, customerId: string, companyId: string) {
  requireCompany(actor, companyId);
  const [company, customer] = await Promise.all([db.company.findUnique({ where: { id: companyId } }), db.customer.findUnique({ where: { id: customerId } })]);
  if (!customer) throw new NotFoundError("Customer not found");
  if (company?.kind !== "remodel") throw new ValidationError("The customer portal is for Bulldog customers");
  return customer;
}

/** The live link for this customer, if the office opened one. */
export async function currentPortal(actor: Actor, customerId: string, companyId: string) {
  await check(actor, customerId, companyId);
  const p = await db.customerPortal.findFirst({ where: { customerId, companyId, revokedAt: null }, orderBy: { createdAt: "desc" } });
  return p && { ...p, link: portalLink(p.token) };
}

export async function openPortal(actor: Actor, customerId: string, companyId: string) {
  const existing = await currentPortal(actor, customerId, companyId);
  if (existing) return existing;
  const p = await db.$transaction(async (tx) => {
    const row = await tx.customerPortal.create({ data: { customerId, companyId, token: randomToken() } });
    await recordActivity(tx, actor, { type: "portal_opened", customerId, body: "Customer portal link made" });
    return row;
  });
  return { ...p, link: portalLink(p.token) };
}

/** Turns the link off; old links then show "can't find". */
export async function revokePortal(actor: Actor, customerId: string, companyId: string) {
  await check(actor, customerId, companyId);
  const { count } = await db.customerPortal.updateMany({ where: { customerId, companyId, revokedAt: null }, data: { revokedAt: new Date() } });
  if (count) await recordActivity(db, actor, { type: "portal_closed", customerId, body: "Customer portal link turned off" });
}

/** What the customer sees. Null for unknown or turned-off links. */
export async function portalByToken(token: string) {
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  const p = await db.customerPortal.findUnique({ where: { token }, include: { company: true, customer: { select: { id: true, name: true } } } });
  if (!p || p.revokedAt || p.company.kind !== "remodel") return null;
  const today = easternYmd(new Date());
  const [quotes, changeOrders, invoices] = await Promise.all([
    portalQuotes(p.companyId, p.customerId),
    portalChangeOrders(p.companyId, p.customerId),
    db.invoice.findMany({ where: { companyId: p.companyId, job: { customerId: p.customerId }, status: "sent" }, include: { items: true, payments: true, adjustments: true, job: { select: { title: true } } }, orderBy: { sentAt: "desc" } }),
  ]);
  await db.customerPortal.update({ where: { id: p.id }, data: { lastViewedAt: new Date() } });
  return {
    company: { name: p.company.name, phone: p.company.phone, color: p.company.color },
    customer: p.customer,
    quotes,
    changeOrders,
    invoices: invoices.map((i) => ({ number: i.number, title: i.job.title, token: i.token, dueOn: i.dueOn, ...invoiceSums(i, today) })),
  };
}
