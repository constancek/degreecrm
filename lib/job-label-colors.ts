// Colors a job label can have. Pure, so client components can use it.

export const LABEL_COLORS = ["gray", "red", "orange", "amber", "green", "teal", "sky", "blue", "violet", "pink"] as const;
export type LabelColor = (typeof LABEL_COLORS)[number];

export const LABEL_CLASS: Record<LabelColor, string> = {
  gray: "bg-gray-100 text-gray-800 ring-gray-300",
  red: "bg-red-100 text-red-800 ring-red-300",
  orange: "bg-orange-100 text-orange-800 ring-orange-300",
  amber: "bg-amber-100 text-amber-900 ring-amber-300",
  green: "bg-green-100 text-green-800 ring-green-300",
  teal: "bg-teal-100 text-teal-800 ring-teal-300",
  sky: "bg-sky-100 text-sky-800 ring-sky-300",
  blue: "bg-blue-100 text-blue-800 ring-blue-300",
  violet: "bg-violet-100 text-violet-800 ring-violet-300",
  pink: "bg-pink-100 text-pink-800 ring-pink-300",
};

export const labelClass = (c: string) => LABEL_CLASS[(LABEL_COLORS as readonly string[]).includes(c) ? (c as LabelColor) : "gray"];

/** DripJobs' usual job labels: offered once in Settings ("Add the usual labels"); the owner can rename or delete them. */
export const USUAL_LABELS: [string, LabelColor][] = [
  ["Touch-Up", "amber"],
  ["Needs Clean", "teal"],
  ["Review Scope", "sky"],
  ["Sched Visit", "blue"],
  ["Mat. Ordered", "green"],
  ["Job Delayed", "red"],
  ["Change Req.", "orange"],
  ["Sched Call", "blue"],
  ["Need Access", "red"],
  ["Reschedule", "orange"],
  ["Collect Dep.", "violet"],
  ["Permit Pend.", "amber"],
  ["Pending Info", "gray"],
  ["Needs Design", "pink"],
  ["Call Back", "sky"],
  ["Inspection", "teal"],
  ["Design Sched", "pink"],
  ["Follow-Up", "violet"],
  ["Paint Ready", "green"],
  ["Clean Needed", "teal"],
  ["Await Funds", "red"],
  ["Send Update", "sky"],
  ["Colors Conf.", "green"],
];
