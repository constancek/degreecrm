// What an automation can do when a card enters a stage. Pure (no database): shared by the editor, the server and MCP.

import { z } from "zod";

const delay = z.number().int().min(0, "The wait can't be negative").max(60 * 24 * 90, "Up to 90 days").default(0);
const text = (what: string, max: number) => z.string().trim().min(1, `Write the ${what}`).max(max);

export const actionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("text_customer"), delayMinutes: delay, message: text("text", 1200) }),
  z.object({ type: z.literal("email_customer"), delayMinutes: delay, subject: text("subject", 200), message: text("email", 10_000) }),
  z.object({
    type: z.literal("alert_team"),
    delayMinutes: delay,
    message: text("alert", 1000),
    bell: z.boolean().default(true),
    discord: z.boolean().default(false),
    emailUserIds: z.array(z.string()).max(30).default([]),
  }),
  z.object({
    type: z.literal("create_task"),
    delayMinutes: delay,
    title: text("task", 200),
    assignedToId: z.string().nullable().default(null),
    dueInDays: z.number().int().min(0).max(365).nullable().default(null),
  }),
  z.object({ type: z.literal("move_stage"), delayMinutes: delay, to: z.string().min(1, "Pick where to move it") }),
  z.object({ type: z.literal("add_label"), delayMinutes: delay, labelId: z.string().min(1, "Pick a label") }),
]);
export type AutomationAction = z.output<typeof actionSchema>;
export type ActionType = AutomationAction["type"];
export const actionsSchema = z.array(actionSchema).min(1, "Add at least one action").max(10, "Up to 10 actions");

export const ACTION_LABEL: Record<ActionType, string> = {
  text_customer: "Text the customer",
  email_customer: "Email the customer",
  alert_team: "Alert the team",
  create_task: "Create a task",
  move_stage: "Move the card",
  add_label: "Add a label",
};

/** Fields the wording can use, filled in when the action runs. */
export const TEMPLATE_FIELDS = ["first_name", "customer_name", "title", "stage", "company", "address"] as const;
export type TemplateValues = Record<(typeof TEMPLATE_FIELDS)[number], string>;

export function fillTemplate(template: string, v: TemplateValues) {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in v ? v[k as keyof TemplateValues] : m));
}

export function waitLabel(minutes: number) {
  if (!minutes) return "right away";
  if (minutes % 1440 === 0) return `after ${minutes / 1440} day${minutes === 1440 ? "" : "s"}`;
  if (minutes % 60 === 0) return `after ${minutes / 60} hour${minutes === 60 ? "" : "s"}`;
  return `after ${minutes} minutes`;
}

/** One line per action, e.g. "Text the customer after 2 days: Hi {first_name}…". */
export function describeAction(a: AutomationAction, names: { stage?: (key: string) => string; user?: (id: string) => string; label?: (id: string) => string } = {}) {
  const head = `${ACTION_LABEL[a.type]} ${waitLabel(a.delayMinutes)}`;
  switch (a.type) {
    case "text_customer":
      return `${head}: ${a.message}`;
    case "email_customer":
      return `${head}: "${a.subject}"`;
    case "alert_team":
      return `${head} (${[a.bell && "bell", a.discord && "Discord", a.emailUserIds.length && `email ${a.emailUserIds.map((u) => names.user?.(u) ?? u).join(", ")}`].filter(Boolean).join(", ") || "nowhere"}): ${a.message}`;
    case "create_task":
      return `${head}: "${a.title}"${a.assignedToId ? ` for ${names.user?.(a.assignedToId) ?? a.assignedToId}` : ""}${a.dueInDays !== null ? `, due in ${a.dueInDays} day${a.dueInDays === 1 ? "" : "s"}` : ""}`;
    case "move_stage":
      return `${head} to ${names.stage?.(a.to) ?? a.to}`;
    case "add_label":
      return `${head}: ${names.label?.(a.labelId) ?? a.labelId}`;
  }
}
