// Degree estimate templates: save an estimate's packages, add-ons, prices and payment schedule under a name and category,
// then start a new estimate for a lead from one. Starting from a template makes an ordinary draft (tax comes from the
// lead's address, prices can be changed); nothing is sent.

import { z } from "zod";
import { db } from "@/lib/db";
import type { Trade } from "@/generated/prisma/enums";
import { ForbiddenError, NotFoundError, ValidationError, runsService, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { createProposalDraft, getProposal, proposalEditInput, saveProposal, toEditInput, type ProposalContentInput } from "./proposals";

const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);
function office(actor: Actor) {
  if (!runsService(actor)) throw new ForbiddenError("Only the office can change estimate templates");
}

const meta = z.object({
  name: z.string().trim().min(1, "Name the template").max(120, "Keep the name under 120 characters"),
  category: z.string().trim().max(60, "Keep the category under 60 characters"),
});

export async function listEstimateTemplates(opts: { trade?: Trade } = {}) {
  return db.estimateTemplate.findMany({ where: opts.trade ? { trade: opts.trade } : {}, orderBy: [{ category: "asc" }, { name: "asc" }] });
}

async function nameFree(name: string, exceptId?: string) {
  const clash = await db.estimateTemplate.findFirst({ where: { name: { equals: name, mode: "insensitive" }, ...(exceptId ? { id: { not: exceptId } } : {}) } });
  if (clash) throw new ValidationError(`There's already a template called ${clash.name}`);
}

/** Saves an estimate (any status) as a template. Tax isn't kept: each new estimate takes the rate for its address. */
export async function saveEstimateTemplate(actor: Actor, proposalId: string, raw: z.input<typeof meta>) {
  office(actor);
  const input = meta.parse(raw);
  const p = await getProposal(actor, proposalId);
  await nameFree(input.name);
  const data = toEditInput(p);
  delete data.taxRateBps;
  delete data.taxLabel;
  return db.estimateTemplate.create({ data: { ...input, trade: p.lead.trade, data, createdByName: nameOf(actor) } });
}

export async function renameEstimateTemplate(actor: Actor, id: string, raw: z.input<typeof meta>) {
  office(actor);
  const input = meta.parse(raw);
  await nameFree(input.name, id);
  const { count } = await db.estimateTemplate.updateMany({ where: { id }, data: input });
  if (!count) throw new NotFoundError("Template not found");
}

export async function deleteEstimateTemplate(actor: Actor, id: string) {
  office(actor);
  const { count } = await db.estimateTemplate.deleteMany({ where: { id } });
  if (!count) throw new NotFoundError("Template not found");
}

/** A new draft estimate for the lead with the template's content, add-on prices and payment schedule. */
export async function startFromTemplate(actor: Actor, leadId: string, templateId: string) {
  const t = await db.estimateTemplate.findUnique({ where: { id: templateId } });
  if (!t) throw new NotFoundError("Template not found");
  const data = proposalEditInput.parse(t.data);
  const draft = await createProposalDraft(actor, leadId, data as ProposalContentInput);
  const saved = await saveProposal(actor, draft.id, data);
  await db.$transaction((tx) => recordActivity(tx, actor, { type: "note", leadId, body: `Estimate v${draft.version} started from the template "${t.name}"` }));
  return saved;
}
