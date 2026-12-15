// Settings -> Job costing: whether a job's price counts the sales tax the customer pays (cost cards and reports), and the
// burden added to employees' wages.

import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, type Actor } from "./actor";

export async function costingSettings() {
  return db.company.findMany({ select: { id: true, name: true, kind: true, costingIncludesTax: true, laborBurdenBps: true }, orderBy: { name: "asc" } });
}

export async function setCostingIncludesTax(actor: Actor, companyId: string, includesTax: boolean) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change job costing");
  const c = await db.company.findUnique({ where: { id: companyId }, select: { id: true } });
  if (!c) throw new NotFoundError("Company not found");
  await db.company.update({ where: { id: companyId }, data: { costingIncludesTax: includesTax } });
}

/** Percent on top of employees' wages (payroll taxes, workers' comp…). Counts for hours logged from now on. */
export async function setLaborBurden(actor: Actor, companyId: string, percent: number) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change job costing");
  if (!Number.isFinite(percent) || percent < 0 || percent > 100) throw new ValidationError("Burden is a percent from 0 to 100");
  const { count } = await db.company.updateMany({ where: { id: companyId }, data: { laborBurdenBps: Math.round(percent * 100) } });
  if (!count) throw new NotFoundError("Company not found");
}
