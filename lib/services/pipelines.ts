// The owner's own sales pipelines for Bulldog deals ("Insurance claims", "Commercial"…), besides the built-in board.
// Each stage IS one of the built-in deal stages (`PipelineStage.after`) and takes its name, so a deal in a pipeline keeps a
// real `stage` underneath and every rule (proposals, won -> job, reports) works unchanged. A pipeline picks which built-in
// stages it uses and their order; each at most once. A deal's column = its
// `customStageId` when set, else the first stage that counts as its stage, else the first stage.

import { z } from "zod";
import { db } from "@/lib/db";
import { DEAL_STAGE_LABEL, OPEN_DEAL_STAGES } from "@/lib/deal-stages";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, type Actor } from "./actor";
import { requireCompany } from "./companies";

export type PipelineStageRow = { id: string; name: string; after: string; sortOrder: number };
export type PipelineRow = { id: string; name: string; archived: boolean; stages: PipelineStageRow[] };

async function remodel(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const c = await db.company.findUnique({ where: { id: companyId }, select: { kind: true } });
  if (c?.kind !== "remodel") throw new ValidationError("Pipelines of your own are for Bulldog's sales deals");
}

/** A pipeline stage's name is its built-in stage's name (older rows may hold a typed name; it isn't shown). */
export const pipelineStageName = (after: string) => DEAL_STAGE_LABEL[after as keyof typeof DEAL_STAGE_LABEL] ?? after;

export async function listPipelines(actor: Actor, companyId: string, opts: { includeArchived?: boolean } = {}): Promise<PipelineRow[]> {
  requireCompany(actor, companyId);
  const rows = await db.pipeline.findMany({
    where: { companyId, ...(opts.includeArchived ? {} : { archived: false }) },
    orderBy: [{ archived: "asc" }, { sortOrder: "asc" }, { name: "asc" }],
    select: { id: true, name: true, archived: true, stages: { orderBy: { sortOrder: "asc" }, select: { id: true, name: true, after: true, sortOrder: true } } },
  });
  return rows.map((p) => ({ ...p, stages: p.stages.map((st) => ({ ...st, name: pipelineStageName(st.after) })) }));
}

export async function getPipeline(actor: Actor, companyId: string, id: string) {
  const p = (await listPipelines(actor, companyId, { includeArchived: true })).find((x) => x.id === id);
  if (!p) throw new NotFoundError("Pipeline not found");
  return p;
}

/** Where a deal shows in its pipeline: `c:<stage id>`, or "won" once it became a job. */
export function pipelineColumn(deal: { stage: string; customStageId: string | null }, stages: PipelineStageRow[]): string {
  if (deal.stage === "won") return "won";
  if (deal.customStageId && stages.some((s) => s.id === deal.customStageId)) return `c:${deal.customStageId}`;
  const s = stages.find((x) => x.after === deal.stage) ?? stages[0];
  return s ? `c:${s.id}` : deal.stage;
}

const stageInput = z.object({
  id: z.string().optional(),
  countsAs: z.enum(OPEN_DEAL_STAGES, { message: `Each stage counts as one of: ${OPEN_DEAL_STAGES.join(", ")}` }),
});
const pipelineInput = z.object({
  name: z.string().trim().min(1, "Name the pipeline").max(60),
  stages: z.array(stageInput).min(1, "Add at least one stage").max(20, "Up to 20 stages"),
});
export type PipelineInput = z.input<typeof pipelineInput>;

/** Creates or replaces a pipeline. Stages are kept by id; stages left out are removed (their deals show in
 * the first stage) and automations on them are switched off. Owner only. */
export async function savePipeline(actor: Actor, companyId: string, id: string | null, raw: PipelineInput) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change pipelines");
  await remodel(actor, companyId);
  const input = pipelineInput.parse(raw);
  const picked = input.stages.map((s) => s.countsAs);
  const twice = picked.find((x, i) => picked.indexOf(x) !== i);
  if (twice) throw new ValidationError(`${pipelineStageName(twice)} is in the list twice`);
  const clash = await db.pipeline.findFirst({ where: { companyId, name: { equals: input.name, mode: "insensitive" }, ...(id ? { NOT: { id } } : {}) } });
  if (clash) throw new ValidationError("There's already a pipeline with that name");
  if (input.name.toLowerCase() === "sales pipeline") throw new ValidationError("That's the built-in board's name");

  return db.$transaction(async (tx) => {
    let pipelineId = id;
    if (id) {
      const row = await tx.pipeline.findFirst({ where: { id, companyId } });
      if (!row) throw new NotFoundError("Pipeline not found");
      await tx.pipeline.update({ where: { id }, data: { name: input.name } });
    } else {
      if ((await tx.pipeline.count({ where: { companyId } })) >= 20) throw new ValidationError("Up to 20 pipelines");
      const last = await tx.pipeline.aggregate({ where: { companyId }, _max: { sortOrder: true } });
      pipelineId = (await tx.pipeline.create({ data: { companyId, name: input.name, sortOrder: (last._max.sortOrder ?? -1) + 1 } })).id;
    }
    const existing = await tx.pipelineStage.findMany({ where: { pipelineId: pipelineId! } });
    const keep = new Set(input.stages.map((s) => s.id).filter((x): x is string => Boolean(x)));
    for (const sid of keep) if (!existing.some((e) => e.id === sid)) throw new ValidationError("A stage id doesn't belong to this pipeline");
    const gone = existing.filter((e) => !keep.has(e.id)).map((e) => e.id);
    if (gone.length) {
      await tx.automation.updateMany({ where: { pipelineId: pipelineId!, stageKey: { in: gone.map((g) => `c:${g}`) } }, data: { active: false } });
      await tx.pipelineStage.deleteMany({ where: { id: { in: gone } } });
    }
    for (const [i, s] of input.stages.entries()) {
      if (s.id) await tx.pipelineStage.update({ where: { id: s.id }, data: { name: pipelineStageName(s.countsAs), after: s.countsAs, sortOrder: i } });
      else await tx.pipelineStage.create({ data: { companyId, board: "pipeline", pipelineId: pipelineId!, name: pipelineStageName(s.countsAs), after: s.countsAs, sortOrder: i } });
    }
    return pipelineId!;
  });
}

/** Archive hides a pipeline from the board picker; it needs its open deals moved first. Restoring brings it back. */
export async function setPipelineArchived(actor: Actor, companyId: string, id: string, archived: boolean) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change pipelines");
  await remodel(actor, companyId);
  const row = await db.pipeline.findFirst({ where: { id, companyId } });
  if (!row) throw new NotFoundError("Pipeline not found");
  if (archived) {
    const open = await db.deal.count({ where: { pipelineId: id, stage: { not: "won" } } });
    if (open) throw new ValidationError(`Move its ${open} open deal${open === 1 ? "" : "s"} to another pipeline first`);
  }
  await db.$transaction([
    db.pipeline.update({ where: { id }, data: { archived } }),
    ...(archived ? [db.automation.updateMany({ where: { pipelineId: id }, data: { active: false } })] : []),
  ]);
}

/** The built-in stages a pipeline can use with their labels, for forms and MCP. */
export const COUNTS_AS = OPEN_DEAL_STAGES.map((s) => ({ id: s, label: DEAL_STAGE_LABEL[s] }));
