// Bulldog's starting appointment event types and colours (DripJobs "New Appointment"); the owner's own list is in
// lib/app-settings.ts. Pure, so client components can use it.

export const APPOINTMENT_TYPES = ["On-Site Estimate", "Site Visit", "Project Walkthrough", "Scope Clarification", "Punch-Out", "Quality Control", "Payment Collection"] as const;
export type AppointmentType = (typeof APPOINTMENT_TYPES)[number];
export const isAppointmentType = (t: string): t is AppointmentType => (APPOINTMENT_TYPES as readonly string[]).includes(t);

/** An On-Site Estimate also makes a deal in Estimate Scheduled; the other types are appointments on their own. */
export const ESTIMATE_TYPE: AppointmentType = "On-Site Estimate";

/** The 22 event colours, in DripJobs' order. Hex values are our own. */
export const EVENT_COLORS = [
  ["purple", "Purple", "#7c3aed"],
  ["red", "Red", "#dc2626"],
  ["salmon", "Salmon", "#f87171"],
  ["orange", "Orange", "#ea580c"],
  ["yellow", "Yellow", "#eab308"],
  ["mint", "Mint", "#34d399"],
  ["green", "Green", "#16a34a"],
  ["dark_blue", "Dark Blue", "#1e3a8a"],
  ["light_blue", "Light Blue", "#60a5fa"],
  ["pink", "Pink", "#ec4899"],
  ["gray", "Gray", "#6b7280"],
  ["seafoam", "Seafoam", "#2dd4bf"],
  ["buttercream", "Buttercream", "#facc15"],
  ["periwinkle", "Periwinkle", "#818cf8"],
  ["blush", "Blush", "#f9a8d4"],
  ["thistle", "Thistle", "#c4b5fd"],
  ["sky_blue", "Sky Blue", "#38bdf8"],
  ["tomato", "Tomato", "#ef4444"],
  ["turquoise", "Turquoise", "#14b8a6"],
  ["plum", "Plum", "#a21caf"],
  ["gold", "Gold", "#ca8a04"],
  ["teal", "Teal", "#0f766e"],
] as const;
export type EventColor = (typeof EVENT_COLORS)[number][0];
export const EVENT_COLOR_KEYS = EVENT_COLORS.map((c) => c[0]) as EventColor[];
export const isEventColor = (c: string): c is EventColor => (EVENT_COLOR_KEYS as string[]).includes(c);
export const eventColorName = (c: string) => EVENT_COLORS.find((x) => x[0] === c)?.[1] ?? "Gray";
export const eventColorHex = (c: string) => EVENT_COLORS.find((x) => x[0] === c)?.[2] ?? "#6b7280";

/** Colour each type starts with until the owner changes it (Settings -> Calendars). Same names as DripJobs' defaults. */
export const DEFAULT_COLOR: Record<AppointmentType, EventColor> = {
  "On-Site Estimate": "purple",
  "Site Visit": "mint",
  "Project Walkthrough": "salmon",
  "Scope Clarification": "light_blue",
  "Punch-Out": "orange",
  "Quality Control": "yellow",
  "Payment Collection": "green",
};

/** Calendar chip style: a coloured left edge on a light tint of the colour. */
export function eventChipStyle(color: string): { borderLeftColor: string; backgroundColor: string } {
  const hex = eventColorHex(color);
  return { borderLeftColor: hex, backgroundColor: `${hex}22` };
}
