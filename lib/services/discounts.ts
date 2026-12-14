// Saved discounts (Settings -> Discounts, owner): a name and either a percent or a dollar amount, per company.
// Bulldog proposals pick one; the pick is copied onto the proposal, so later changes here never touch a proposal.

import { z } from "zod";
import { db } from "@/lib/db";
import { formatCents } from "@/lib/money";
import { formatPct } from "@/lib/quote-math";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, type Actor } from "./actor";
import { requireCompany } from "./companies";

const input = z
  .object({
    name: z.string().trim().min(1, "Name the discount").max(120, "Keep the name under 120 characters"),
    percentBps: z.number().int().min(1, "Enter a percent above 0").max(10_000, "A percent can't be over 100").nullable(),
    amountCents: z.number().int().min(1, "Enter an amount above $0").max(100_000_000).nullable(),
  })
  .refine((d) => (d.percentBps === null) !== (d.amountCents === null), { message: "Enter a percent or a dollar amount, not both" });
export type DiscountInput = z.input<typeof input>;

export const discountValue = (d: { percentBps: number | null; amountCents: number | null }) => (d.percentBps ? `${formatPct(d.percentBps)} off` : `${formatCents(d.amountCents ?? 0, { cents: true })} off`);

export async function listDiscounts(actor: Actor, companyId: string, opts: { includeInactive?: boolean } = {}) {
  requireCompany(actor, companyId);
  return db.discount.findMany({ where: { companyId, ...(opts.includeInactive ? {} : { active: true }) }, orderBy: [{ active: "desc" }, { name: "asc" }] });
}

function owner(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change saved discounts");
}

export async function saveDiscount(actor: Actor, companyId: string, id: string | null, raw: DiscountInput) {
  owner(actor, companyId);
  const data = input.parse(raw);
  const clash = await db.discount.findFirst({ where: { companyId, name: { equals: data.name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) } });
  if (clash) throw new ValidationError(`There's already a discount called ${clash.name}`);
  if (!id) return db.discount.create({ data: { companyId, ...data } });
  const { count } = await db.discount.updateMany({ where: { id, companyId }, data });
  if (!count) throw new NotFoundError("Discount not found");
  return db.discount.findUniqueOrThrow({ where: { id } });
}

export async function setDiscountActive(actor: Actor, companyId: string, id: string, active: boolean) {
  owner(actor, companyId);
  const { count } = await db.discount.updateMany({ where: { id, companyId }, data: { active } });
  if (!count) throw new NotFoundError("Discount not found");
}
