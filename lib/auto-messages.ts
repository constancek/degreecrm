// Automatic customer messages and the switches that stop them. Pure: shared by Settings, the senders and the contact page.
//
// Two layers of "off": the company (Settings -> Automatic messages, `Company.autoOff`) and the contact (opt-outs on the
// contact, also set by the customer on the unsubscribe page). A message goes out only when both allow it.

export const AUTO_KINDS = {
  drips: { label: "Drips", help: "Email and text sequences that start when a deal or job enters a stage (Drips page)." },
  appointment_reminders: { label: "Appointment reminders", help: "Before each estimate visit and appointment, to the contact." },
  job_reminders: { label: "Job reminders", help: "Before a job's start date, to the customer." },
  invoice_reminders: { label: "Invoice reminders", help: "After a sent invoice's due date while it has a balance." },
  review_requests: { label: "Review requests", help: "After a job is set to Completed, with the review link (Settings -> Proposal page)." },
  change_request_replies: { label: "Change request replies", help: "Right after a customer asks for changes on a proposal, to say it arrived." },
  financing_updates: { label: "Financing updates", help: "When Acorn's email says a customer has offers or is approved. Email only, once each." },
} as const;
export type AutoKind = keyof typeof AUTO_KINDS;
export const AUTO_KEYS = Object.keys(AUTO_KINDS) as AutoKind[];

/** Timing per kind (Company.autoConfig). Everything but drips starts switched off. */
export type AutoConfig = {
  appointment_reminders: { on: boolean; hoursBefore: number; email: boolean; sms: boolean };
  job_reminders: { on: boolean; daysBefore: number; sendHour: number; email: boolean; sms: boolean };
  invoice_reminders: { on: boolean; daysAfterDue: number; repeatDays: number; maxReminders: number; email: boolean; sms: boolean };
  review_requests: { on: boolean; daysAfter: number; email: boolean; sms: boolean };
  change_request_replies: { on: boolean; email: boolean; sms: boolean };
  /** There is no text for these: `sms` is always false. */
  financing_updates: { on: boolean; email: boolean; sms: boolean };
};
export const AUTO_DEFAULTS: AutoConfig = {
  appointment_reminders: { on: false, hoursBefore: 24, email: true, sms: true },
  job_reminders: { on: false, daysBefore: 1, sendHour: 17, email: true, sms: true },
  invoice_reminders: { on: false, daysAfterDue: 3, repeatDays: 7, maxReminders: 3, email: true, sms: false },
  review_requests: { on: false, daysAfter: 1, email: true, sms: true },
  change_request_replies: { on: false, email: true, sms: false },
  financing_updates: { on: false, email: true, sms: false },
};

const int = (v: unknown, d: number, min: number, max: number) => (typeof v === "number" && Number.isInteger(v) && v >= min && v <= max ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === "boolean" ? v : d);

/** The stored settings with defaults filled in and out-of-range numbers replaced. */
export function autoConfig(raw: unknown): AutoConfig {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, Record<string, unknown> | undefined>;
  const a = r.appointment_reminders ?? {}, j = r.job_reminders ?? {}, i = r.invoice_reminders ?? {}, v = r.review_requests ?? {}, q = r.change_request_replies ?? {}, f = r.financing_updates ?? {};
  const D = AUTO_DEFAULTS;
  return {
    appointment_reminders: { on: bool(a.on, false), hoursBefore: int(a.hoursBefore, D.appointment_reminders.hoursBefore, 1, 168), email: bool(a.email, true), sms: bool(a.sms, true) },
    job_reminders: { on: bool(j.on, false), daysBefore: int(j.daysBefore, D.job_reminders.daysBefore, 0, 14), sendHour: int(j.sendHour, D.job_reminders.sendHour, 7, 20), email: bool(j.email, true), sms: bool(j.sms, true) },
    invoice_reminders: { on: bool(i.on, false), daysAfterDue: int(i.daysAfterDue, D.invoice_reminders.daysAfterDue, 0, 90), repeatDays: int(i.repeatDays, D.invoice_reminders.repeatDays, 1, 60), maxReminders: int(i.maxReminders, D.invoice_reminders.maxReminders, 1, 10), email: bool(i.email, true), sms: bool(i.sms, false) },
    review_requests: { on: bool(v.on, false), daysAfter: int(v.daysAfter, D.review_requests.daysAfter, 0, 30), email: bool(v.email, true), sms: bool(v.sms, true) },
    change_request_replies: { on: bool(q.on, false), email: bool(q.email, true), sms: bool(q.sms, false) },
    financing_updates: { on: bool(f.on, false), email: true, sms: false },
  };
}

export const autoOn = (company: { autoOff: string[]; autoConfig?: unknown }, kind: AutoKind) => (kind === "drips" ? !company.autoOff.includes("drips") : autoConfig(company.autoConfig)[kind].on);

export type OptOuts = { smsOptOut: boolean; dripsOff: boolean; blastsOff: boolean; remindersOff: boolean; emailOptOut: boolean; emailSuppressed: boolean };

/** The contact's switches, in the order the contact page and the unsubscribe page show them. */
export const OPT_OUTS = [
  { key: "dripsOff", label: "Opt out of drips", customer: "Follow-up emails and texts" },
  { key: "blastsOff", label: "Opt out of blasts", customer: "Newsletters and announcements" },
  { key: "remindersOff", label: "Opt out of reminders", customer: "Appointment reminders" },
  { key: "emailOptOut", label: "Opt out of all emails", customer: "Every automatic email (follow-ups, newsletters, reminders)" },
  { key: "smsOptOut", label: "Opt out of all texts", customer: "Every text message" },
] as const satisfies readonly { key: keyof OptOuts; label: string; customer: string }[];
export type OptOutKey = (typeof OPT_OUTS)[number]["key"];

/** Why this automatic message can't go to this contact, or null. `kind` = which opt-out applies besides the channel ones. */
export function optOutReason(c: OptOuts, channel: "email" | "sms", kind: "drip" | "blast" | "reminder" | "other"): string | null {
  if (kind === "drip" && c.dripsOff) return "the contact opted out of drips";
  if (kind === "blast" && c.blastsOff) return "the contact opted out of blasts";
  if (kind === "reminder" && c.remindersOff) return "the contact opted out of reminders";
  if (channel === "email" && c.emailOptOut) return "the contact opted out of all emails";
  if (channel === "email" && c.emailSuppressed) return "the contact's email is suppressed (it bounced)";
  if (channel === "sms" && c.smsOptOut) return "the contact opted out of texts";
  return null;
}

/** The contact list's Status filter (DripJobs' list). */
export const CONTACT_STATUSES = [
  ["active", "Active"],
  ["inactive", "Inactive"],
  ["invalid_email", "Invalid Email"],
  ["invalid_phone", "Invalid Phone"],
  ["blasts_off", "Opt Out Of Blasts"],
  ["drips_off", "Opt Out Of Drips"],
  ["reminders_off", "Opt Out Of Reminders"],
  ["email_off", "Opt Out Of All Emails"],
  ["sms_off", "Opt Out Of All Texts"],
  ["email_suppressed", "Email Suppressed"],
] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number][0];

/** Plain format checks for the contact list's Invalid Email / Invalid Phone filters. */
export const validEmail = (e: string | null | undefined) => !!e && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e.trim());
export const validPhone = (p: string | null | undefined) => !!p && /^\+1\d{10}$/.test(p.trim());

/** Wait in minutes as DripJobs shows it: "immediately", "30 Minutes", "2 Days". */
export function waitText(minutes: number) {
  if (!minutes) return "immediately";
  const [n, unit] = minutes % 1440 === 0 ? [minutes / 1440, "Day"] : minutes % 60 === 0 ? [minutes / 60, "Hour"] : [minutes, "Minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
}

export const WAIT_UNITS = [
  ["minutes", "Minute(s)", 1],
  ["hours", "Hour(s)", 60],
  ["days", "Day(s)", 1440],
] as const;
export type WaitUnit = (typeof WAIT_UNITS)[number][0];

/** Splits minutes into the biggest whole unit, for the editor. */
export function splitWait(minutes: number): { amount: number; unit: WaitUnit } {
  if (minutes && minutes % 1440 === 0) return { amount: minutes / 1440, unit: "days" };
  if (minutes && minutes % 60 === 0) return { amount: minutes / 60, unit: "hours" };
  return { amount: minutes, unit: "minutes" };
}

export const DRIP_METHODS = [
  ["email", "Email"],
  ["sms", "Text"],
  ["both", "Both"],
] as const;
export type DripMethod = (typeof DRIP_METHODS)[number][0];

/** Keywords a drip can use (DripJobs' names). Ones with no value for a card are left as written. */
export const DRIP_KEYWORDS = [
  "first-name", "last-name", "contact-name", "company-name", "company-phone", "company-website",
  "salesperson-name", "salesperson-first-name", "salesperson-email", "salesperson-phone",
  "project-manager-name", "project-manager-email", "project-manager-phone",
  "deal-name", "deal-number", "deal-amount",
  "appointment-date", "appointment-time", "appointment-start-time", "appointment-end-time", "appointment-location",
  "job-date", "job-time", "job-start-date", "job-end-date", "job-location",
  "view-quote-button", "view-proposals-button", "view-invoices-button",
] as const;

/** Link keywords: a button in an email, the bare link in a text. */
export const DRIP_BUTTONS: Record<string, string> = {
  "view-quote-button": "View proposal",
  "view-proposals-button": "View proposals",
  "view-invoices-button": "View invoices",
};
