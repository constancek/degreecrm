// Bulldog's Settings -> Calendars and App defaults (`Company.appSettings`, DripJobs "Calendar" and "App Settings" tabs).
// Pure: pages, forms and services share it. Anything missing or out of range falls back to the default.

import { APPOINTMENT_TYPES, DEFAULT_COLOR, ESTIMATE_TYPE, isEventColor, type EventColor } from "./appointment-types";
import { PAY_METHODS } from "./invoice-labels";
import type { InvoicePayMethod } from "@/generated/prisma/enums";

export type EventType = { name: string; color: EventColor };
export type AppSettings = {
  /** On-Site Estimate is always first and can't be renamed or deleted (it makes a deal). */
  eventTypes: EventType[];
  /** Colour of the person's own Google events on the Appointments calendar. */
  googleColor: EventColor;
  showHolidays: boolean;
  crewOnBanner: boolean;
  totalOnBanner: boolean;
  /** "HH:MM" a new schedule day starts with; "" = all day. */
  jobStartTime: string;
  /** "Send later" starts at tomorrow, this time. */
  proposalSendTime: string;
  invoiceSendTime: string;
  /** Given to leads from booking forms when the contact has no salesperson; "" = nobody. */
  salespersonId: string;
  /** Put on the job made from a booking-form lead; "" = nobody. */
  projectManagerId: string;
  /** Ways to pay offered when a payment is typed in. */
  payMethods: InvoicePayMethod[];
  /** Contact types besides Homeowner, Builder, Company and Other. */
  contactTypes: string[];
  /** The confirmation boxes on a new On-Site Estimate start ticked. */
  estimateConfirm: boolean;
};

export const DEFAULT_EVENT_TYPES: EventType[] = APPOINTMENT_TYPES.map((name) => ({ name, color: DEFAULT_COLOR[name] }));

export const isTime = (t: unknown): t is string => typeof t === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);
const str = (v: unknown) => (typeof v === "string" ? v : "");

export function appSettings(raw: unknown): AppSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const stored = Array.isArray(r.eventTypes)
    ? (r.eventTypes as Partial<EventType>[]).filter((t) => t && str(t.name)).map((t) => ({ name: str(t.name), color: isEventColor(str(t.color)) ? (t.color as EventColor) : ("gray" as EventColor) }))
    : null;
  const methods = Array.isArray(r.payMethods) ? PAY_METHODS.filter((m) => (r.payMethods as unknown[]).includes(m)) : [];
  return {
    eventTypes: !stored ? DEFAULT_EVENT_TYPES : [stored.find((t) => t.name === ESTIMATE_TYPE) ?? DEFAULT_EVENT_TYPES[0]!, ...stored.filter((t) => t.name !== ESTIMATE_TYPE)],
    googleColor: isEventColor(str(r.googleColor)) ? (r.googleColor as EventColor) : "gray",
    showHolidays: bool(r.showHolidays, true),
    crewOnBanner: bool(r.crewOnBanner, false),
    totalOnBanner: bool(r.totalOnBanner, false),
    jobStartTime: isTime(r.jobStartTime) ? r.jobStartTime : "",
    proposalSendTime: isTime(r.proposalSendTime) ? r.proposalSendTime : "08:00",
    invoiceSendTime: isTime(r.invoiceSendTime) ? r.invoiceSendTime : "08:00",
    salespersonId: str(r.salespersonId),
    projectManagerId: str(r.projectManagerId),
    payMethods: methods.length ? methods : PAY_METHODS,
    contactTypes: Array.isArray(r.contactTypes) ? (r.contactTypes as unknown[]).map(str).filter(Boolean) : [],
    estimateConfirm: bool(r.estimateConfirm, false),
  };
}

/** Colour a type starts with; gray for a type that was deleted. */
export const typeColor = (types: EventType[], name: string): EventColor => types.find((t) => t.name === name)?.color ?? "gray";
