// Bulldog crews (DripJobs "Crews"): a named crew with a colour, put on jobs ("No Crew Assigned" until then). The owner
// keeps the list in Settings -> Crews; the office picks a job's crew and project manager on the job page or the board.
// A crew is a label for planning; the people paid for the work stay in Crew (Worker) and work logs.

import { z } from "zod";
import { db } from "@/lib/db";
import { EVENT_COLOR_KEYS, type EventColor } from "@/lib/appointment-types";
import { ForbiddenError, NotFoundError, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { requireCompany } from "./companies";

const crewInput = z.object({
  name: z.string().trim().min(1, "Give the crew a name").max(80),
  color: z.enum(EVENT_COLOR_KEYS as [EventColor, ...EventColor[]]),
});

async function remodel(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const c = await db.company.findUnique({ where: { id: companyId }, select: { kind: true } });
  if (!c) throw new NotFoundError("Company not found");
  if (c.kind !== "remodel") throw new ValidationError("Crews are for Bulldog's jobs");
}

export async function listCrews(actor: Actor, companyId: string) {
  if (!canWorkIn(actor, companyId)) return [];
  return db.crew.findMany({ where: { companyId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { jobs: true } } } });
}

export async function saveCrew(actor: Actor, companyId: string, id: string | null, raw: z.input<typeof crewInput>) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner edits crews");
  await remodel(actor, companyId);
  const d = crewInput.parse(raw);
  const clash = await db.crew.findFirst({ where: { companyId, name: { equals: d.name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) } });
  if (clash) throw new ValidationError(`There is already a crew called ${clash.name}`);
  if (!id) return db.crew.create({ data: { companyId, ...d, sortOrder: await db.crew.count({ where: { companyId } }) } });
  const crew = await db.crew.findFirst({ where: { id, companyId } });
  if (!crew) throw new NotFoundError("Crew not found");
  return db.crew.update({ where: { id }, data: d });
}

/** Jobs that had it show "No Crew Assigned" again. */
export async function deleteCrew(actor: Actor, companyId: string, id: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner edits crews");
  const crew = await db.crew.findFirst({ where: { id, companyId } });
  if (!crew) throw new NotFoundError("Crew not found");
  await db.crew.delete({ where: { id } });
}

/** People who can be a job's project manager: the owner and office staff of the company. */
export async function projectManagers(actor: Actor, companyId: string) {
  if (!canWorkIn(actor, companyId)) return [];
  return db.user.findMany({ where: { active: true, OR: [{ role: "owner" }, { role: "office", companyIds: { has: companyId } }] }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

const teamInput = z.object({ projectManagerId: z.string().trim().max(40).default(""), crewId: z.string().trim().max(40).default("") });

/** A remodel job's project manager and crew (empty = none). */
export async function setJobTeam(actor: Actor, jobId: string, raw: z.input<typeof teamInput>) {
  const d = teamInput.parse(raw);
  const job = await db.job.findFirst({ where: { id: jobId, leadId: null }, include: { assignedTo: { select: { name: true } }, crew: { select: { name: true } } } });
  if (!job || !canWorkIn(actor, job.companyId)) throw new NotFoundError("Job not found");
  if (actor.kind === "user" && actor.role === "tech") throw new ForbiddenError("Office only");
  const pm = d.projectManagerId ? (await projectManagers(actor, job.companyId)).find((u) => u.id === d.projectManagerId) : null;
  if (d.projectManagerId && !pm) throw new ValidationError("Pick someone from the office");
  const crew = d.crewId ? await db.crew.findFirst({ where: { id: d.crewId, companyId: job.companyId } }) : null;
  if (d.crewId && !crew) throw new ValidationError("That crew isn't there any more");
  const changes: string[] = [];
  if ((job.assignedToId ?? "") !== d.projectManagerId) changes.push(`Project manager: ${pm?.name ?? "none"}`);
  if ((job.crewId ?? "") !== d.crewId) changes.push(`Crew: ${crew?.name ?? "none"}`);
  if (!changes.length) return job;
  return db.$transaction(async (tx) => {
    const updated = await tx.job.update({ where: { id: jobId }, data: { assignedToId: pm?.id ?? null, crewId: crew?.id ?? null } });
    await recordActivity(tx, actor, { type: "job_edited", jobId, body: changes.join(". ") });
    return updated;
  });
}
