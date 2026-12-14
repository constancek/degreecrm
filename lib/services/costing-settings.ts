// Settings -> Job costing: whether a job's price counts the sales tax the customer pays (cost cards and reports).

import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError, isOwner, type Actor } from "./actor";

export async function costingSettings() {
  return db.company.findMany({ select: { id: true, name: true, kind: true, costingIncludesTax: true }, orderBy: { name: "asc" } });
}

export async function setCostingIncludesTax(actor: Actor, companyId: string, includesTax: boolean) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change job costing");
  const c = await db.company.findUnique({ where: { id: companyId }, select: { id: true } });
  if (!c) throw new NotFoundError("Company not found");
  await db.company.update({ where: { id: companyId }, data: { costingIncludesTax: includesTax } });
}
