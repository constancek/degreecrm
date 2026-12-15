// Automatic customer messages and the switches that stop them. Pure: shared by Settings, the senders and the contact page.
//
// Two layers of "off": the company (Settings -> Automatic messages, `Company.autoOff`) and the contact (opt-outs on the
// contact, also set by the customer on the unsubscribe page). A message goes out only when both allow it.

export const AUTO_KINDS = {
  drips: { label: "Drips", help: "Email and text sequences that start when a deal or job enters a stage (Drips page)." },
} as const;
export type AutoKind = keyof typeof AUTO_KINDS;
export const AUTO_KEYS = Object.keys(AUTO_KINDS) as AutoKind[];

export const autoOn = (company: { autoOff: string[] }, kind: AutoKind) => !company.autoOff.includes(kind);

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
export function optOutReason(c: OptOuts, channel: "email" | "sms", kind: "drip" | "blast" | "reminder"): string | null {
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
