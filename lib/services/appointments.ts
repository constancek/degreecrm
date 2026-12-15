// Bulldog appointments (DripJobs "Appointments" / "New Appointment"). The event types are the owner's list (app-settings.ts). An On-Site Estimate is a deal's
// estimate visit: making one creates the deal (Estimate Scheduled) and the appointment lives on the deal, as before. The
// others are `Appointment` rows on a contact. Both show on the Appointments calendar and on the contact's page.
// Confirmation email / text go only when the form asks, through messaging.ts (test mode reaches test addresses only).

import { z } from "zod";
import { db } from "@/lib/db";
import { typeColor, type EventType } from "@/lib/app-settings";
import { ESTIMATE_TYPE, isEventColor } from "@/lib/appointment-types";
import { emailHtml, fillTemplate } from "@/lib/message-templates";
import { normalizePhone } from "@/lib/phone";
import { NotFoundError, ValidationError, canWorkIn, type Actor } from "./actor";
import { appSettingsOf } from "./app-settings";
import { recordActivity } from "./activity";
import { requireCompany } from "./companies";
import { findConflicts } from "./conflicts";
import { createDeal, dealOwners, scheduleDeal } from "./deals";
import { easternMidnight } from "./dispatch";
import { estimateDrips, startDrip, stopDrip } from "./drips";
import { findOrCreateCustomer, findOrCreateProperty } from "./leads";
import { removeGoogleCopies, syncAppointment } from "./bulldog-gcal";
import { sendEmailAs, sendTextAs, templateFor } from "./messaging";
import { scheduleUsers } from "./job-schedule";
import { getCustomer } from "./customers";
import { flushOutboxSoon } from "./outbox";

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time");
const text = (max: number) => z.string().trim().max(max).default("");

const whenWhere = {
  color: z.string().refine(isEventColor, "Pick an event colour"),
  userId: text(60),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date"),
  start: hhmm,
  end: hhmm,
  street: text(200),
  unit: text(60),
  city: text(100),
  state: text(2),
  zip: text(10),
  details: text(5000),
};

const appointmentInput = z.object({
  type: text(60),
  /** "" = an individual; else the business the contact belongs to. */
  businessId: text(60),
  /** "" = a new contact from the name fields. */
  customerId: text(60),
  firstName: text(100),
  lastName: text(100),
  email: text(200),
  phone: text(40),
  /** On-Site Estimate only: the deal it makes. */
  source: text(200),
  dealName: text(200),
  ownerId: text(60),
  /** "" = the stage's usual sequence, "none" = no drip, else a sequence's id. */
  drip: text(60),
  ...whenWhere,
  sendEmail: z.boolean().default(false),
  sendSms: z.boolean().default(false),
  smsBody: text(1000),
});
export type AppointmentFormInput = z.input<typeof appointmentInput>;

const editInput = z.object({ type: text(60), ...whenWhere });
export type AppointmentEditInput = z.input<typeof editInput>;

const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
function times(i: { date: string; start: string; end: string }) {
  const day = easternMidnight(i.date).getTime();
  const start = new Date(day + minutesOf(i.start) * 60_000);
  const end = new Date(day + minutesOf(i.end) * 60_000);
  if (end <= start) throw new ValidationError("The end time must be after the start time");
  return { start, end };
}

async function remodel(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  if (company.kind !== "remodel") throw new ValidationError("Appointments are for Bulldog");
  return company;
}

async function checkType(companyId: string, type: string) {
  if (!(await appSettingsOf(companyId)).eventTypes.some((t) => t.name === type)) throw new ValidationError("Pick an event type from the list");
}

async function checkAssignee(actor: Actor, companyId: string, userId: string) {
  if (!userId) return null;
  const person = (await scheduleUsers(actor, companyId)).find((u) => u.id === userId);
  if (!person) throw new ValidationError("Assign it to someone who works in this company");
  return person;
}

const addressText = (a: { street: string; unit: string; city: string; state: string; zip: string }) =>
  [[a.street, a.unit].filter(Boolean).join(" "), a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");

const DATE = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" });
const TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });

/** Keyword values for the confirmation templates. */
export function keywordValues(o: {
  company: { name: string; phone: string; website: string };
  customer: { name: string };
  type: string;
  start: Date;
  location: string;
  salesperson: string;
  sender: string;
}) {
  const parts = o.customer.name.trim().split(/\s+/);
  return {
    "company-name": o.company.name,
    "company-phone": o.company.phone,
    "company-website": o.company.website,
    "customer-name": o.customer.name,
    "first-name": parts[0] ?? "",
    "last-name": parts.slice(1).join(" ") || undefined,
    "current-user-name": o.sender,
    "appointment-type": o.type,
    "appointment-date": DATE.format(o.start),
    "appointment-time": TIME.format(o.start),
    "appointment-location": o.location || "your home",
    "salesperson-name": o.salesperson || o.sender,
  };
}

/** The text the form starts with (the company's Appointment SMS template, keywords left in for the office to see). */
export async function appointmentSmsTemplate(companyId: string) {
  return (await templateFor(companyId, "appointment_sms")).body;
}

type Sent = { channel: "email" | "sms"; ok: boolean; reason?: string };

/** Sends the confirmations the form asked for. Never throws; each try is logged (OutboundMessage, kind appointment). */
async function sendConfirmations(
  actor: Actor,
  companyId: string,
  recordId: string,
  o: { customerId: string; type: string; start: Date; location: string; salesperson: string; sendEmail: boolean; sendSms: boolean; smsBody: string; moved?: boolean },
): Promise<Sent[]> {
  if (!o.sendEmail && !o.sendSms) return [];
  const signature = o.sendEmail && actor.kind === "user" ? ((await db.user.findUnique({ where: { id: actor.id }, select: { emailSignature: true } }))?.emailSignature ?? "") : "";
  const [company, customer] = await Promise.all([db.company.findUniqueOrThrow({ where: { id: companyId } }), db.customer.findUniqueOrThrow({ where: { id: o.customerId } })]);
  const sender = actor.kind === "user" ? actor.name : actor.label;
  const values = keywordValues({ company, customer, type: o.type, start: o.start, location: o.location, salesperson: o.salesperson, sender });
  const out: Sent[] = [];
  const log = (channel: "email" | "sms", to: string, subject: string, body: string, error?: string) =>
    db.outboundMessage.create({
      data: {
        companyId,
        kind: "appointment",
        recordId,
        jobId: null,
        customerId: o.customerId,
        channel,
        to: to || (channel === "email" ? "(no email)" : "(no phone)"),
        subject,
        body,
        status: error ? "failed" : "sent",
        error: error ?? null,
        sentAt: error ? null : new Date(),
        createdById: actor.kind === "user" ? actor.id : null,
      },
    });
  const attempt = async (channel: "email" | "sms", to: string, subject: string, body: string, send: () => Promise<unknown>) => {
    try {
      if (!to) throw new ValidationError(channel === "email" ? "This contact has no email address" : "This contact has no phone number");
      if (channel === "sms" && customer.smsOptOut) throw new ValidationError("This contact asked not to get texts");
      await send();
      await log(channel, to, subject, body);
      out.push({ channel, ok: true });
    } catch (e) {
      const reason = e instanceof ValidationError ? e.message : channel === "email" ? "The email didn't go through" : "The text didn't go through";
      if (!(e instanceof ValidationError)) console.error("[appointment confirmation]", channel, e);
      await log(channel, to, subject, body, reason);
      out.push({ channel, ok: false, reason });
    }
  };
  if (o.sendEmail) {
    const t = await templateFor(companyId, o.moved ? "appointment_rescheduled_email" : "appointment_email");
    const subject = fillTemplate(t.subject, values);
    const body = [fillTemplate(t.body, values), signature].filter(Boolean).join("\n\n");
    await attempt("email", customer.email ?? "", subject, body, () => sendEmailAs(company, { to: customer.email!, subject, text: body, html: emailHtml(body, "") }));
  }
  if (o.sendSms) {
    const body = fillTemplate(o.smsBody || (await templateFor(companyId, o.moved ? "appointment_rescheduled_sms" : "appointment_sms")).body, values);
    const phone = normalizePhone(customer.phone) ?? "";
    await attempt("sms", phone, "", body, () => sendTextAs(company, { to: phone, content: body }));
  }
  return out;
}

/**
 * Tells the customer about an appointment as it stands now: the confirmation, or "re-scheduled" when `moved`. For the
 * ticks on the change forms (an Appointment row, or a deal's estimate visit).
 */
export async function tellCustomer(actor: Actor, on: { appointmentId: string } | { dealId: string }, o: { email: boolean; sms: boolean; moved: boolean }) {
  if (!o.email && !o.sms) return [];
  const send = { sendEmail: o.email, sendSms: o.sms, smsBody: "", moved: o.moved };
  if ("appointmentId" in on) {
    const a = await load(actor, on.appointmentId);
    return sendConfirmations(actor, a.companyId, a.id, { customerId: a.customerId, type: a.type, start: a.start, location: addressText(a), salesperson: a.user?.name ?? "", ...send });
  }
  const d = await db.deal.findUnique({ where: { id: on.dealId }, include: { property: true } });
  if (!d || !canWorkIn(actor, d.companyId)) throw new NotFoundError("Deal not found");
  if (!d.appointmentAt) throw new ValidationError("This deal has no appointment");
  const p = d.property;
  const location = p ? addressText({ street: p.street, unit: p.unit ?? "", city: p.city ?? "", state: p.state ?? "", zip: p.zip ?? "" }) : "";
  return sendConfirmations(actor, d.companyId, d.id, { customerId: d.customerId, type: d.appointmentType || "Appointment", start: d.appointmentAt, location, salesperson: d.appointmentWith, ...send });
}

/** "Saved. Text not sent: <why>" when a ticked message didn't go, else null. */
export function notSent(sent: Sent[]) {
  return sent.some((s) => !s.ok) ? `The appointment is saved. ${confirmationSummary(sent)}` : null;
}

/** "Sent the text", "Email not sent: <why>". */
export function confirmationSummary(sent: Sent[]) {
  return sent
    .map((s) => (s.ok ? (s.channel === "email" ? "Confirmation email sent." : "Confirmation text sent.") : `${s.channel === "email" ? "Email" : "Text"} not sent: ${s.reason}`))
    .join(" ");
}

/**
 * New appointment from the Appointments page. Returns `conflicts` (and saves nothing) when the person assigned is
 * already busy then, unless `force`.
 */
export type CreateResult = { conflicts: string[] } | { kind: "deal" | "appointment"; id: string; sent: Sent[] };

export async function createAppointment(actor: Actor, companyId: string, raw: AppointmentFormInput, opts: { force?: boolean } = {}): Promise<CreateResult> {
  const i = appointmentInput.parse(raw);
  await remodel(actor, companyId);
  await checkType(companyId, i.type);
  const { start, end } = times(i);
  const person = await checkAssignee(actor, companyId, i.userId);
  if (i.type === ESTIMATE_TYPE && i.ownerId && !(await dealOwners(actor, companyId)).some((u) => u.id === i.ownerId))
    throw new ValidationError("Pick a project manager from the list");
  const drips = i.type === ESTIMATE_TYPE && i.drip && i.drip !== "none" ? (await estimateDrips(actor, companyId)).drips : [];
  if (i.type === ESTIMATE_TYPE && i.drip && i.drip !== "none" && !drips.some((d) => d.id === i.drip)) throw new ValidationError("Pick a drip from the list");
  let business: { id: string } | null = null;
  if (i.businessId) {
    business = await db.business.findFirst({ where: { id: i.businessId, companyId }, select: { id: true } });
    if (!business) throw new ValidationError("Pick a business from the list");
  }
  if (i.customerId) {
    const c = await getCustomer(actor, i.customerId);
    if (business && c.businessId !== business.id) throw new ValidationError("Pick one of that business's contacts, or add a new one");
  } else if (!`${i.firstName}${i.lastName}`.trim()) throw new ValidationError("Pick a contact or enter the new contact's name");

  if (!opts.force && person) {
    const conflicts = await findConflicts({ intervals: [{ start, end }], userIds: [person.id], crewIds: [] });
    if (conflicts.length) return { conflicts };
  }

  // The contact and the address.
  const { customer, property } = await db.$transaction(async (tx) => {
    const customer = i.customerId
      ? await tx.customer.findUniqueOrThrow({ where: { id: i.customerId } })
      : await findOrCreateCustomer(tx, actor, {
          name: `${i.firstName} ${i.lastName}`.trim(),
          phone: i.phone || undefined,
          email: i.email || undefined,
          type: business ? "commercial" : "residential",
        });
    if (business && !customer.businessId) await tx.customer.update({ where: { id: customer.id }, data: { businessId: business.id } });
    const property = i.street
      ? await findOrCreateProperty(tx, customer.id, {
          street: i.street,
          unit: i.unit || undefined,
          city: i.city || undefined,
          state: i.state || undefined,
          zip: i.zip || undefined,
          county: undefined,
          notes: undefined,
        })
      : await tx.property.findFirst({ where: { customerId: customer.id }, orderBy: { createdAt: "asc" } });
    return { customer, property };
  });
  const where = property
    ? { street: property.street, unit: property.unit ?? "", city: property.city ?? "", state: property.state ?? "", zip: property.zip ?? "" }
    : { street: "", unit: "", city: "", state: "", zip: "" };
  const location = addressText(where);
  const confirm = { customerId: customer.id, type: i.type, start, location, salesperson: person?.name ?? "", sendEmail: i.sendEmail, sendSms: i.sendSms, smsBody: i.smsBody };

  if (i.type === ESTIMATE_TYPE) {
    const deal = await createDeal(
      actor,
      companyId,
      {
        title: i.dealName || customer.name,
        customerName: "",
        customerPhone: "",
        customerEmail: "",
        street: "",
        city: "",
        state: "",
        zip: "",
        source: i.source,
        stage: "estimate_requested",
        valueCents: 0,
        notes: "",
      },
      { customerId: customer.id },
    );
    await db.deal.update({ where: { id: deal.id }, data: { propertyId: property?.id ?? deal.propertyId, ...(i.ownerId ? { ownerId: i.ownerId } : {}) } });
    await scheduleDeal(actor, deal.id, {
      date: i.date,
      time: i.start,
      minutes: Math.round((end.getTime() - start.getTime()) / 60_000),
      type: i.type,
      with: "",
      userId: person?.id ?? null,
      calendarId: null,
      color: i.color,
      details: i.details,
    });
    if (i.drip === "none") {
      // Fine when the stage starts nothing by itself.
      await stopDrip(actor, { dealId: deal.id }).catch((e) => {
        if (!(e instanceof ValidationError)) throw e;
      });
    } else if (i.drip && !drips.find((d) => d.id === i.drip)!.isDefault) await startDrip(actor, { dealId: deal.id }, i.drip);
    const sent = await sendConfirmations(actor, companyId, deal.id, confirm);
    return { kind: "deal" as const, id: deal.id, sent };
  }

  const appt = await db.$transaction(async (tx) => {
    const a = await tx.appointment.create({
      data: {
        companyId,
        customerId: customer.id,
        type: i.type,
        color: i.color,
        userId: person?.id ?? null,
        start,
        end,
        ...where,
        details: i.details,
        syncState: "pending",
        createdByName: actor.kind === "user" ? actor.name : actor.label,
      },
    });
    await recordActivity(tx, actor, {
      type: "appointment_set",
      customerId: customer.id,
      body: `${i.type} set for ${DATE.format(start)}, ${TIME.format(start)}${person ? ` with ${person.name}` : ""}`,
    });
    return a;
  });
  await syncAppointment(appt.id);
  await flushOutboxSoon();
  const sent = await sendConfirmations(actor, companyId, appt.id, confirm);
  return { kind: "appointment" as const, id: appt.id, sent };
}

async function load(actor: Actor, id: string) {
  const a = await db.appointment.findUnique({
    where: { id },
    include: {
      customer: { select: { id: true, name: true, phone: true, email: true, business: { select: { id: true, legalName: true } } } },
      user: { select: { id: true, name: true } },
    },
  });
  if (!a || !canWorkIn(actor, a.companyId)) throw new NotFoundError("Appointment not found");
  return a;
}

export async function getAppointment(actor: Actor, id: string) {
  const a = await load(actor, id);
  const messages = await db.outboundMessage.findMany({ where: { kind: "appointment", recordId: id }, orderBy: { createdAt: "desc" } });
  return { ...a, address: addressText(a), messages };
}
export type AppointmentView = Awaited<ReturnType<typeof getAppointment>>;

export async function updateAppointment(actor: Actor, id: string, raw: AppointmentEditInput, opts: { force?: boolean } = {}): Promise<{ conflicts?: string[]; moved?: boolean }> {
  const before = await load(actor, id);
  const i = editInput.parse(raw);
  // A type deleted in Settings stays on the appointments that have it. An estimate is made from New Appointment: it needs its deal.
  if (i.type !== before.type) {
    if (i.type === ESTIMATE_TYPE) throw new ValidationError("Make an On-Site Estimate from New Appointment: it creates the deal");
    await checkType(before.companyId, i.type);
  }
  const { start, end } = times(i);
  const person = await checkAssignee(actor, before.companyId, i.userId);
  if (!opts.force && person) {
    const conflicts = await findConflicts({ intervals: [{ start, end }], userIds: [person.id], crewIds: [], ignore: { appointmentId: id } });
    if (conflicts.length) return { conflicts };
  }
  await db.$transaction(async (tx) => {
    await tx.appointment.update({
      where: { id },
      data: {
        type: i.type,
        color: i.color,
        userId: person?.id ?? null,
        start,
        end,
        street: i.street,
        unit: i.unit,
        city: i.city,
        state: i.state,
        zip: i.zip,
        details: i.details,
        syncState: "pending",
      },
    });
    const moved = before.start.getTime() !== start.getTime();
    await recordActivity(tx, actor, {
      type: "appointment_changed",
      customerId: before.customerId,
      body: `${i.type} ${moved ? `moved to ${DATE.format(start)}, ${TIME.format(start)}` : "changed"}`,
    });
  });
  await syncAppointment(id);
  return { moved: before.start.getTime() !== start.getTime() };
}

export async function deleteAppointment(actor: Actor, id: string) {
  const a = await load(actor, id);
  await db.$transaction(async (tx) => {
    await tx.appointment.delete({ where: { id } });
    await recordActivity(tx, actor, { type: "appointment_deleted", customerId: a.customerId, body: `${a.type} on ${DATE.format(a.start)} deleted` });
  });
  await removeGoogleCopies([a]);
  return a.customerId;
}

/** One item on the Appointments calendar: a deal's estimate visit or an Appointment row. */
export type CalendarItem = {
  key: string;
  kind: "deal" | "appointment";
  id: string;
  href: string;
  type: string;
  color: string;
  start: Date;
  end: Date;
  customerName: string;
  title: string;
  userId: string | null;
  userName: string;
  address: string;
};

const colorFor = (types: EventType[], type: string, color: string) => (isEventColor(color) ? color : typeColor(types, type));

/** Appointments starting in [from, to), optionally of one type, one person's or one contact's. */
export async function appointmentCalendar(
  actor: Actor,
  companyId: string,
  from: Date,
  to: Date,
  f: { type?: string; userId?: string; customerId?: string } = {},
): Promise<CalendarItem[]> {
  requireCompany(actor, companyId);
  const who = f.customerId ? { customerId: f.customerId } : {};
  const [{ eventTypes }, deals, rows] = await Promise.all([
    appSettingsOf(companyId),
    db.deal.findMany({
      where: { companyId, ...who, appointmentAt: { gte: from, lt: to }, ...(f.userId ? { appointmentUserId: f.userId } : {}), ...(f.type ? { appointmentType: f.type } : {}) },
      select: {
        id: true,
        title: true,
        appointmentAt: true,
        appointmentEnd: true,
        appointmentType: true,
        appointmentColor: true,
        appointmentWith: true,
        appointmentUserId: true,
        customer: { select: { name: true } },
        property: true,
      },
      take: 500,
    }),
    db.appointment.findMany({
      where: { companyId, ...who, start: { gte: from, lt: to }, ...(f.userId ? { userId: f.userId } : {}), ...(f.type ? { type: f.type } : {}) },
      include: { customer: { select: { name: true } }, user: { select: { name: true } } },
      take: 500,
    }),
  ]);
  const items: CalendarItem[] = [
    ...deals.map((d) => ({
      key: `deal:${d.id}`,
      kind: "deal" as const,
      id: d.id,
      href: `/sales/${d.id}`,
      type: d.appointmentType || "Appointment",
      color: colorFor(eventTypes, d.appointmentType, d.appointmentColor),
      start: d.appointmentAt!,
      end: d.appointmentEnd ?? new Date(d.appointmentAt!.getTime() + 3_600_000),
      customerName: d.customer.name,
      title: d.title,
      userId: d.appointmentUserId,
      userName: d.appointmentWith,
      address: d.property
        ? addressText({ street: d.property.street, unit: d.property.unit ?? "", city: d.property.city ?? "", state: d.property.state ?? "", zip: d.property.zip ?? "" })
        : "",
    })),
    ...rows.map((a) => ({
      key: `appointment:${a.id}`,
      kind: "appointment" as const,
      id: a.id,
      href: `/appointments/${a.id}`,
      type: a.type,
      color: colorFor(eventTypes, a.type, a.color),
      start: a.start,
      end: a.end,
      customerName: a.customer.name,
      title: a.type,
      userId: a.userId,
      userName: a.user?.name ?? "",
      address: addressText(a),
    })),
  ];
  return items.sort((a, b) => a.start.getTime() - b.start.getTime());
}

/** A contact's appointments with this company, newest first: estimate visits on deals and the other types. */
export async function customerAppointments(actor: Actor, companyId: string, customerId: string) {
  return (await appointmentCalendar(actor, companyId, new Date(0), new Date(8.64e15), { customerId })).reverse();
}
