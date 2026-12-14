// Degree pipeline columns the owner hides on the board (Settings -> Pipeline columns). Hiding never moves a lead or
// changes what a stage does; the board offers "Show hidden columns" when leads sit in one.

import { db } from "@/lib/db";
import { STAGE_IDS } from "@/lib/stages";
import type { LeadStage } from "@/generated/prisma/enums";
import { ForbiddenError, ValidationError, isOwner, type Actor } from "./actor";

/** New requests land in "new", so it always shows. */
export const ALWAYS_SHOWN: LeadStage[] = ["new"];

export async function hiddenStages(): Promise<LeadStage[]> {
  const c = await db.company.findFirst({ where: { kind: "service" }, select: { hiddenStages: true } });
  return (c?.hiddenStages ?? []).filter((s): s is LeadStage => (STAGE_IDS as string[]).includes(s));
}

export async function setHiddenStages(actor: Actor, stages: string[]) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change the pipeline columns");
  const unique = [...new Set(stages)];
  if (unique.some((s) => !(STAGE_IDS as string[]).includes(s))) throw new ValidationError("That isn't a pipeline column");
  if (unique.some((s) => ALWAYS_SHOWN.includes(s as LeadStage))) throw new ValidationError("New requests always show");
  await db.company.updateMany({ where: { kind: "service" }, data: { hiddenStages: unique } });
}
