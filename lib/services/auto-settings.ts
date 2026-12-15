// Settings -> Automatic messages: the company's on/off switch for each kind of automatic customer message
// (lib/auto-messages.ts AUTO_KINDS). Senders check `autoOn` at the moment they send.

import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { AUTO_KEYS, AUTO_KINDS, autoConfig, autoOn, type AutoConfig, type AutoKind } from "@/lib/auto-messages";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, type Actor } from "./actor";
import { requireCompany } from "./companies";

export async function autoSettings(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const c = await db.company.findUnique({ where: { id: companyId } });
  if (!c) throw new NotFoundError("Company not found");
  const cfg = autoConfig(c.autoConfig);
  return {
    kinds: AUTO_KEYS.map((k) => ({ key: k, ...AUTO_KINDS[k], on: autoOn(c, k) })),
    config: cfg,
    reviewUrl: c.reviewUrl,
    sendMode: c.sendMode,
  };
}

/** Owner: one kind of automatic message on or off for the whole company. */
export async function setAutoOn(actor: Actor, companyId: string, kind: AutoKind, on: boolean) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner changes this");
  requireCompany(actor, companyId);
  if (!AUTO_KEYS.includes(kind)) throw new ValidationError("Unknown kind of message");
  const c = await db.company.findUnique({ where: { id: companyId } });
  if (!c) throw new NotFoundError("Company not found");
  if (kind === "drips") {
    const off = new Set(c.autoOff);
    if (on) off.delete(kind);
    else off.add(kind);
    await db.company.update({ where: { id: companyId }, data: { autoOff: [...off] } });
    return;
  }
  const cfg = autoConfig(c.autoConfig);
  cfg[kind].on = on;
  await db.company.update({ where: { id: companyId }, data: { autoConfig: cfg as unknown as Prisma.InputJsonValue } });
}

/** Owner: the timing of one kind (numbers are checked; anything out of range is refused). */
export async function saveAutoTiming<K extends Exclude<AutoKind, "drips">>(actor: Actor, companyId: string, kind: K, values: Partial<Omit<AutoConfig[K], "on">>) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner changes this");
  requireCompany(actor, companyId);
  if (!AUTO_KEYS.includes(kind) || (kind as string) === "drips") throw new ValidationError("Unknown kind of message");
  const c = await db.company.findUnique({ where: { id: companyId } });
  if (!c) throw new NotFoundError("Company not found");
  const cfg = autoConfig(c.autoConfig);
  const merged = { ...cfg[kind], ...values } as Record<string, unknown>;
  const checked = autoConfig({ [kind]: merged })[kind] as Record<string, unknown>;
  for (const [k, v] of Object.entries(values)) {
    if (checked[k] !== v) throw new ValidationError(`${LIMITS[k] ?? "That value is out of range"}`);
  }
  if (!checked.email && !checked.sms) throw new ValidationError("Tick email, text or both");
  await db.company.update({ where: { id: companyId }, data: { autoConfig: { ...cfg, [kind]: checked } as unknown as Prisma.InputJsonValue } });
}

const LIMITS: Record<string, string> = {
  hoursBefore: "Hours before: 1 to 168",
  daysBefore: "Days before: 0 to 14",
  sendHour: "Send at: between 7 am and 8 pm",
  daysAfterDue: "Days after the due date: 0 to 90",
  repeatDays: "Repeat every: 1 to 60 days",
  maxReminders: "Up to: 1 to 10 reminders",
  daysAfter: "Days after: 0 to 30",
};
