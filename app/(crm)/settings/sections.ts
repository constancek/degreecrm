// Settings sections, in menu order. Plain module so server and client code can share it.
export const SETTINGS_SECTIONS = [
  { key: "company", label: "Company", owner: true },
  { key: "profile", label: "My profile", owner: false },
  { key: "team", label: "Team and logins", owner: true },
  { key: "app", label: "App defaults (Bulldog)", owner: true },
  { key: "crew", label: "Crew paperwork", owner: true },
  { key: "invoices", label: "Invoices", owner: true },
  { key: "proposals", label: "Proposals (Bulldog)", owner: true },
  { key: "proposal-page", label: "Proposal page (Bulldog)", owner: true },
  { key: "pdf", label: "PDF options (Bulldog)", owner: true },
  { key: "costing", label: "Job costing", owner: true },
  { key: "discounts", label: "Discounts (Bulldog)", owner: true },
  { key: "pipeline", label: "Pipeline columns", owner: true },
  { key: "pipelines", label: "Pipelines (Bulldog)", owner: true },
  { key: "automations", label: "Automations", owner: true },
  { key: "booking", label: "Booking forms (Bulldog)", owner: true },
  { key: "calendars", label: "Calendars (Bulldog)", owner: true },
  { key: "labels", label: "Card labels", owner: true },
  { key: "crews", label: "Crews (Bulldog)", owner: true },
  { key: "sources", label: "Lead sources", owner: true },
  { key: "fields", label: "Custom fields", owner: true },
  { key: "taxes", label: "Sales tax", owner: true },
  { key: "terms", label: "Terms and conditions", owner: true },
  { key: "email", label: "Email and texting", owner: true },
  { key: "payments", label: "Payments", owner: true },
  { key: "templates", label: "Message templates", owner: true },
  { key: "auto", label: "Automatic messages (Bulldog)", owner: true },
  { key: "alerts", label: "Notifications", owner: false },
  { key: "texts", label: "Automatic texts", owner: true, href: "/settings/texts" },
  { key: "notifications", label: "Discord alerts", owner: true },
  { key: "dripjobs", label: "Copy from DripJobs", owner: true },
  { key: "connections", label: "Connections", owner: false },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]["key"];

export function sectionsFor(isOwner: boolean) {
  return SETTINGS_SECTIONS.filter((s) => isOwner || !s.owner);
}

export function sectionHref(s: (typeof SETTINGS_SECTIONS)[number]) {
  return "href" in s ? s.href : `/settings?section=${s.key}`;
}
