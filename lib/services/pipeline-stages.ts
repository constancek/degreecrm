// The owner's own pipeline columns (Settings -> Pipeline columns), on the Degree lead board and Bulldog's sales board.
// A column sits after a built-in stage. A card in it keeps its built-in stage underneath, so every text and automatic
// move works as before: moving a card into one never texts anyone, and any stage change (by hand or automatic) takes
// the card out. Deleting a column puts its cards back in the column of their stage.

import { z } from "zod";
import { db } from "@/lib/db";
import { OPEN_DEAL_STAGES } from "@/lib/deal-stages";
import { STAGES } from "@/lib/stages";
import { ForbiddenError, NotFoundError, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";

export type Board = "lead" | "deal";
export const BOARD_KIND = { lead: "service", deal: "remodel" } as const;

/** Built-in stages a column may follow, in board order. */
export function afterChoices(board: Board): string[] {
  return board === "lead" ? STAGES.filter((s) => s.id !== "lost").map((s) => s.id) : [...OPEN_DEAL_STAGES];
}

export type CustomColumn = { id: string; name: string; after: string; sortOrder: number };

/** A company's columns for one board, in board order within each built-in stage. */
export async function customColumns(companyId: string, board: Board): Promise<CustomColumn[]> {
  const rows = await db.pipelineStage.findMany({ where: { companyId, board }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }], select: { id: true, name: true, after: true, sortOrder: true } });
  const order = afterChoices(board);
  return rows.sort((a, b) => order.indexOf(a.after) - order.indexOf(b.after) || a.sortOrder - b.sortOrder);
}

/** Bulldog's "Move" choices: built-in open stages with the owner's columns after theirs (`c:<id>`). */
export async function dealMoveChoices(companyId: string) {
  const { DEAL_STAGE_LABEL } = await import("@/lib/deal-stages");
  const custom = await customColumns(companyId, "deal");
  return OPEN_DEAL_STAGES.flatMap((s) => [{ key: s as string, label: DEAL_STAGE_LABEL[s] }, ...custom.filter((c) => c.after === s).map((c) => ({ key: `c:${c.id}`, label: c.name }))]);
}

/** Degree has one service company; its lead board uses that company's columns. */
export async function leadBoardColumns(): Promise<CustomColumn[]> {
  const c = await db.company.findFirst({ where: { kind: "service" }, select: { id: true } });
  return c ? customColumns(c.id, "lead") : [];
}

/** Built-in stage ids with the custom columns slotted in after their stage: `c:<id>` for custom ones. */
export function boardOrder(builtIn: string[], custom: CustomColumn[]): string[] {
  return builtIn.flatMap((s) => [s, ...custom.filter((c) => c.after === s).map((c) => `c:${c.id}`)]);
}

async function ownerCompany(actor: Actor, companyId: string, board: Board) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change the pipeline columns");
  const company = await db.company.findUnique({ where: { id: companyId }, select: { id: true, kind: true } });
  if (!company || !canWorkIn(actor, companyId)) throw new NotFoundError("Company not found");
  if (company.kind !== BOARD_KIND[board]) throw new ValidationError("That board belongs to the other company");
  return company;
}

const input = z.object({
  name: z.string().trim().min(1, "Name the column").max(40, "Keep the name under 40 characters"),
  after: z.string(),
});

export async function savePipelineStage(actor: Actor, companyId: string, board: Board, id: string | null, raw: z.input<typeof input>) {
  await ownerCompany(actor, companyId, board);
  const { name, after } = input.parse(raw);
  if (!afterChoices(board).includes(after)) throw new ValidationError("Pick where the column goes");
  const builtInNames = board === "lead" ? STAGES.map((s) => s.label) : Object.values((await import("@/lib/deal-stages")).DEAL_STAGE_LABEL);
  if (builtInNames.some((n) => n.toLowerCase() === name.toLowerCase())) throw new ValidationError("A built-in column already has that name");
  const clash = await db.pipelineStage.findFirst({ where: { companyId, board, name: { equals: name, mode: "insensitive" }, ...(id ? { NOT: { id } } : {}) } });
  if (clash) throw new ValidationError("There's already a column with that name");
  if (id) {
    const row = await db.pipelineStage.findFirst({ where: { id, companyId, board } });
    if (!row) throw new NotFoundError("Column not found");
    return db.pipelineStage.update({ where: { id }, data: { name, after, ...(after !== row.after ? { sortOrder: await nextOrder(companyId, board, after) } : {}) } });
  }
  if ((await db.pipelineStage.count({ where: { companyId, board } })) >= 20) throw new ValidationError("Up to 20 columns of your own");
  return db.pipelineStage.create({ data: { companyId, board, name, after, sortOrder: await nextOrder(companyId, board, after) } });
}

async function nextOrder(companyId: string, board: Board, after: string) {
  const last = await db.pipelineStage.aggregate({ where: { companyId, board, after }, _max: { sortOrder: true } });
  return (last._max.sortOrder ?? -1) + 1;
}

/** Deletes a column; its cards go back to the column of their stage. */
export async function deletePipelineStage(actor: Actor, companyId: string, board: Board, id: string) {
  await ownerCompany(actor, companyId, board);
  const row = await db.pipelineStage.findFirst({ where: { id, companyId, board } });
  if (!row) throw new NotFoundError("Column not found");
  await db.pipelineStage.delete({ where: { id } });
}

/** Swaps a column with its neighbour after the same built-in stage. */
export async function movePipelineStage(actor: Actor, companyId: string, board: Board, id: string, dir: "up" | "down") {
  await ownerCompany(actor, companyId, board);
  const row = await db.pipelineStage.findFirst({ where: { id, companyId, board } });
  if (!row) throw new NotFoundError("Column not found");
  const siblings = (await customColumns(companyId, board)).filter((c) => c.after === row.after);
  const i = siblings.findIndex((c) => c.id === id);
  const j = dir === "up" ? i - 1 : i + 1;
  if (j < 0 || j >= siblings.length) return;
  const order = siblings.map((c) => c.id);
  [order[i], order[j]] = [order[j]!, order[i]!];
  await db.$transaction(order.map((cid, n) => db.pipelineStage.update({ where: { id: cid }, data: { sortOrder: n } })));
}
