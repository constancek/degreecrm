// Settings -> Automatic messages: the company's on/off switch for each kind of automatic customer message
// (lib/auto-messages.ts AUTO_KINDS). Senders check `autoOn` at the moment they send.

import { db } from "@/lib/db";
import { AUTO_KEYS, AUTO_KINDS, autoOn, type AutoKind } from "@/lib/auto-messages";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, type Actor } from "./actor";
import { requireCompany } from "./companies";

export async function autoSettings(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const c = await db.company.findUnique({ where: { id: companyId } });
  if (!c) throw new NotFoundError("Company not found");
  return AUTO_KEYS.map((k) => ({ key: k, ...AUTO_KINDS[k], on: autoOn(c, k) }));
}

/** Owner: one kind of automatic message on or off for the whole company. */
export async function setAutoOn(actor: Actor, companyId: string, kind: AutoKind, on: boolean) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner changes this");
  requireCompany(actor, companyId);
  if (!AUTO_KEYS.includes(kind)) throw new ValidationError("Unknown kind of message");
  const c = await db.company.findUnique({ where: { id: companyId } });
  if (!c) throw new NotFoundError("Company not found");
  const off = new Set(c.autoOff);
  if (on) off.delete(kind);
  else off.add(kind);
  await db.company.update({ where: { id: companyId }, data: { autoOff: [...off] } });
}
