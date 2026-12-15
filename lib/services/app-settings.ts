// Settings -> Calendars (event types, holidays, banners) and App defaults for Bulldog. Owner only; lib/app-settings.ts fills defaults.
// Event types are stored as text on appointments and deals, so a rename also renames them there and a delete leaves them as they are.

import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { appSettings, isTime, type AppSettings } from "@/lib/app-settings";
import { ESTIMATE_TYPE, isEventColor, type EventColor } from "@/lib/appointment-types";
import { CONTACT_KINDS, CONTACT_KIND_LABEL } from "@/lib/customer-source";
import { PAY_METHODS } from "@/lib/invoice-labels";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, type Actor } from "./actor";
import { requireCompany } from "./companies";

type Tx = Prisma.TransactionClient;

/** The company's settings. The caller has already checked who is asking (pages and services of that company). */
export async function appSettingsOf(companyId: string, tx: Tx | typeof db = db): Promise<AppSettings> {
  const c = await tx.company.findUnique({ where: { id: companyId }, select: { appSettings: true } });
  return appSettings(c?.appSettings);
}

/** Reads, changes and writes the settings with the company row locked, so two saves can't lose each other. */
async function change(actor: Actor, companyId: string, fn: (s: AppSettings, tx: Tx) => Promise<Partial<AppSettings>> | Partial<AppSettings>) {
  requireCompany(actor, companyId);
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change these settings");
  await db.$transaction(async (tx) => {
    const [row] = await tx.$queryRaw<{ kind: string; appSettings: unknown }[]>`SELECT "kind"::text, "appSettings" FROM "Company" WHERE "id" = ${companyId} FOR UPDATE`;
    if (!row) throw new NotFoundError("Company not found");
    if (row.kind !== "remodel") throw new ValidationError("These settings are for Bulldog");
    const now = appSettings(row.appSettings);
    const next = { ...now, ...(await fn(now, tx)) };
    await tx.company.update({ where: { id: companyId }, data: { appSettings: next as unknown as Prisma.InputJsonValue } });
  });
}

/** Adds (no `old`) or changes an event type. */
export async function saveEventType(actor: Actor, companyId: string, old: string | null, raw: { name: string; color: string }) {
  const name = raw.name.trim().replace(/\s+/g, " ");
  if (!isEventColor(raw.color)) throw new ValidationError("Pick a colour");
  const color: EventColor = raw.color;
  if (!name) throw new ValidationError("Give the event type a name");
  if (name.length > 60) throw new ValidationError("Keep the name under 60 characters");
  await change(actor, companyId, async (s, tx) => {
    if (old && !s.eventTypes.some((t) => t.name === old)) throw new NotFoundError("Event type not found");
    if (old === ESTIMATE_TYPE && name !== ESTIMATE_TYPE) throw new ValidationError("On-Site Estimate keeps its name: it makes the deal");
    if ([...s.eventTypes.map((t) => t.name), "Google Event"].some((t) => t !== old && t.toLowerCase() === name.toLowerCase())) throw new ValidationError(`There is already an event type called ${name}`);
    if (!old) {
      if (s.eventTypes.length >= 40) throw new ValidationError("That's the most event types you can have");
      return { eventTypes: [...s.eventTypes, { name, color }] };
    }
    if (old !== name) {
      await tx.appointment.updateMany({ where: { companyId, type: old }, data: { type: name } });
      await tx.deal.updateMany({ where: { companyId, appointmentType: old }, data: { appointmentType: name } });
    }
    return { eventTypes: s.eventTypes.map((t) => (t.name === old ? { name, color } : t)) };
  });
}

/** No longer offered; appointments that have it keep it. */
export async function deleteEventType(actor: Actor, companyId: string, name: string) {
  if (name === ESTIMATE_TYPE) throw new ValidationError("On-Site Estimate can't be deleted");
  await change(actor, companyId, (s) => ({ eventTypes: s.eventTypes.filter((t) => t.name !== name) }));
}

export async function saveGoogleColor(actor: Actor, companyId: string, color: string) {
  if (!isEventColor(color)) throw new ValidationError("Pick a colour");
  await change(actor, companyId, () => ({ googleColor: color }));
}

export async function saveCalendarDisplay(actor: Actor, companyId: string, v: Pick<AppSettings, "showHolidays" | "crewOnBanner" | "totalOnBanner">) {
  await change(actor, companyId, () => ({ showHolidays: v.showHolidays, crewOnBanner: v.crewOnBanner, totalOnBanner: v.totalOnBanner }));
}

export type DefaultsInput = {
  jobStartTime: string;
  proposalSendTime: string;
  invoiceSendTime: string;
  salespersonId: string;
  projectManagerId: string;
  payMethods: string[];
  /** One per line (or comma). */
  contactTypes: string;
  estimateConfirm: boolean;
};

export async function saveAppDefaults(actor: Actor, companyId: string, v: DefaultsInput) {
  if (v.jobStartTime && !isTime(v.jobStartTime)) throw new ValidationError("Pick a job start time");
  if (!isTime(v.proposalSendTime) || !isTime(v.invoiceSendTime)) throw new ValidationError("Pick a time for sending later");
  const payMethods = PAY_METHODS.filter((m) => v.payMethods.includes(m));
  if (!payMethods.length) throw new ValidationError("Keep at least one way to pay");
  const builtIn = new Set(CONTACT_KINDS.flatMap((k) => [k as string, CONTACT_KIND_LABEL[k].toLowerCase()]));
  const contactTypes = [...new Map(v.contactTypes.split(/[\n,]/).map((t) => t.trim()).filter((t) => t && !builtIn.has(t.toLowerCase())).map((t) => [t.toLowerCase(), t])).values()];
  if (contactTypes.some((t) => t.length > 40)) throw new ValidationError("Keep each contact type under 40 characters");
  if (contactTypes.length > 30) throw new ValidationError("Up to 30 contact types");
  await change(actor, companyId, async (s, tx) => {
    // Someone who left can stay picked until the owner changes it; a new pick has to work here.
    for (const [id, was] of [[v.salespersonId, s.salespersonId], [v.projectManagerId, s.projectManagerId]] as const)
      if (id && id !== was && !(await worksIn(tx, companyId, id))) throw new ValidationError("Pick someone who works in this company");
    const { jobStartTime, proposalSendTime, invoiceSendTime, salespersonId, projectManagerId, estimateConfirm } = v;
    return { jobStartTime, proposalSendTime, invoiceSendTime, salespersonId, projectManagerId, estimateConfirm, payMethods, contactTypes };
  });
}

const worksIn = (tx: Tx | typeof db, companyId: string, id: string) =>
  tx.user.findFirst({ where: { id, active: true, OR: [{ role: "owner" }, { role: "office", companyIds: { has: companyId } }] }, select: { id: true } });

/** Who an incoming lead goes to, when they still work here. */
export async function incomingDefaults(companyId: string, tx: Tx | typeof db = db) {
  const s = await appSettingsOf(companyId, tx);
  return {
    salespersonId: s.salespersonId && (await worksIn(tx, companyId, s.salespersonId)) ? s.salespersonId : null,
    projectManagerId: s.projectManagerId && (await worksIn(tx, companyId, s.projectManagerId)) ? s.projectManagerId : null,
  };
}
