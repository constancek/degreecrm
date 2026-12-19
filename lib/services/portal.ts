// Bulldog customer portal (DripJobs-style): one private link per customer and company, listing the proposals, change
// orders and invoices that company sent them, each linking to its own page. The office opens or turns off the link;
// nothing is sent from here (the office copies the link and shares it themselves).

import { db } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { clientUrl } from "@/lib/env";
import { SOCIALS, socialsOf, type Socials } from "@/lib/company-look";
import { invoiceSums } from "@/lib/invoice-labels";
import { NotFoundError, SYSTEM, ValidationError, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { defaultBookingUrl, publicBookingForm } from "./booking-forms";
import { formatPhone } from "@/lib/phone";
import { portalChangeOrders } from "./change-orders";
import { companyDocumentFile } from "./company-look";
import { requireCompany } from "./companies";
import { easternYmd } from "./dispatch";
import { unsubscribeLink } from "./drips";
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

type MenuCompany = { id: string; name: string; phone: string; website: string; reviewUrl: string; socials: unknown; logoPath: string | null; logoVersion: number; color: string };

/** The frame around every customer page (DripJobs-style portal): top bar, left menu, follow-us links. */
export type PortalFrame = {
  company: { name: string; phone: string; logo: string | null; color: string };
  links: {
    proposals: string | null;
    invoices: string | null;
    appointment: string | null;
    settings: string;
    /** Company Documents (insurance, warranty, W-9...): only when the company shares some. */
    documents: string | null;
    website: string;
    reviews: string;
  };
  socials: { key: keyof Socials; label: string; href: string }[];
};

const portalPath = (token: string, page = "proposals") => `/portal/${token}/${page}`;

async function frameOf(c: MenuCompany, customerId: string, token: string | null): Promise<PortalFrame> {
  const socials = socialsOf(c.socials);
  const [booking, docCount] = await Promise.all([defaultBookingUrl(c.id), token ? db.companyDocument.count({ where: { companyId: c.id } }) : 0]);
  return {
    company: { name: c.name, phone: c.phone, logo: c.logoPath ? `/brand/logo?company=${c.id}&v=${c.logoVersion}` : null, color: c.color },
    links: {
      proposals: token && portalPath(token, "proposals"),
      invoices: token && portalPath(token, "invoices"),
      appointment: booking && (token ? portalPath(token, "appointment") : booking),
      settings: token ? portalPath(token, "settings") : unsubscribeLink(customerId, c.id).replace(clientUrl(), ""),
      documents: token && docCount > 0 ? portalPath(token, "documents") : null,
      website: c.website,
      reviews: c.reviewUrl,
    },
    socials: (Object.entries(SOCIALS) as [keyof Socials, string][]).flatMap(([key, label]) => (socials[key] ? [{ key, label, href: socials[key] }] : [])),
  };
}

/**
 * The frame for one of this customer's pages (proposal, invoice, change order, preferences). Like DripJobs, every page a
 * customer gets is inside their portal: the first time, a portal link is made for them. A link the office turned off
 * stays off (the menu then has no My Proposals / My Invoices).
 */
export async function portalFrameFor(companyId: string, customerId: string | null): Promise<PortalFrame | null> {
  if (!customerId) return null;
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company || company.kind !== "remodel") return null;
  let live = await db.customerPortal.findFirst({ where: { customerId, companyId, revokedAt: null }, orderBy: { createdAt: "desc" } });
  if (!live && !(await db.customerPortal.count({ where: { customerId, companyId } }))) {
    live = await db.$transaction(async (tx) => {
      const row = await tx.customerPortal.create({ data: { customerId, companyId, token: randomToken() } });
      await recordActivity(tx, SYSTEM("Customer portal"), { type: "portal_opened", customerId, body: "Customer portal link made when the customer opened a document" });
      return row;
    });
  }
  return frameOf(company, customerId, live?.token ?? null);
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
    db.invoice.findMany({ where: { companyId: p.companyId, job: { customerId: p.customerId }, status: "sent" }, include: { items: true, payments: true, adjustments: true, property: true, job: { select: { title: true, property: true } } }, orderBy: { sentAt: "desc" } }),
  ]);
  await db.customerPortal.update({ where: { id: p.id }, data: { lastViewedAt: new Date() } });
  return {
    frame: await frameOf(p.company, p.customerId, p.token),
    company: { name: p.company.name, phone: p.company.phone, color: p.company.color },
    customer: p.customer,
    companyId: p.companyId,
    quotes,
    changeOrders,
    invoices: invoices.map((i) => {
      const site = i.property ?? i.job.property;
      const address = site ? [site.street, site.unit, site.city, [site.state, site.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
      return { number: i.number, title: i.job.title, token: i.token, dueOn: i.dueOn, address, offlineRequested: Boolean(i.offlineRequestedAt && !i.payments.some((p) => p.createdAt >= i.offlineRequestedAt!)), ...invoiceSums(i, today) };
    }),
  };
}

/** Request Appointment inside the portal: the company's default booking form, filled in with what we know. */
export async function portalAppointment(token: string) {
  const p = await portalByToken(token);
  if (!p) return null;
  const def = await db.bookingForm.findFirst({ where: { companyId: p.companyId, isDefault: true }, select: { slug: true } });
  const found = def && (await publicBookingForm(def.slug));
  const c = await db.customer.findUnique({ where: { id: p.customer.id }, include: { properties: { orderBy: { createdAt: "asc" }, take: 1 } } });
  const home = c?.properties[0];
  const [firstName, ...rest] = (c?.name ?? "").trim().split(/\s+/);
  const prefill = {
    firstName: firstName ?? "",
    lastName: rest.join(" "),
    email: c?.email ?? "",
    phone: c?.phone ? formatPhone(c.phone) : "",
    street: home?.street ?? "",
    unit: home?.unit ?? "",
    city: home?.city ?? "",
    state: home?.state ?? "",
    zip: home?.zip ?? "",
  };
  return { portal: p, slug: def?.slug ?? null, found, prefill };
}

/** Company Documents inside the portal: the company's shared files, grouped by category (DripJobs' tiles). */
export async function portalDocuments(token: string) {
  const p = await portalByToken(token);
  if (!p) return null;
  const docs = await db.companyDocument.findMany({ where: { companyId: p.companyId }, orderBy: [{ category: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, category: true } });
  const groups = new Map<string, { id: string; name: string }[]>();
  for (const d of docs) groups.set(d.category, [...(groups.get(d.category) ?? []), { id: d.id, name: d.name }]);
  return { portal: p, groups: [...groups].map(([category, files]) => ({ category, files })) };
}

/** One shared company file, for a live portal link only. */
export async function portalDocumentFile(token: string, docId: string) {
  if (!/^[\w-]{20,64}$/.test(token)) return null;
  const p = await db.customerPortal.findUnique({ where: { token }, select: { companyId: true, revokedAt: true } });
  if (!p || p.revokedAt) return null;
  return companyDocumentFile(docId, p.companyId);
}
