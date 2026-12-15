// Lead sources the owner manages per company: Degree's "Heard about us" on leads, Bulldog's Source on deals.
// Records keep the name as text, so turning a source off never changes history; renaming renames it on them.

import { z } from "zod";
import { db } from "@/lib/db";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, type Actor } from "./actor";
import { requireCompany } from "./companies";

/** What most local trades track; offered as a one-click start. */
export const USUAL_SOURCES = ["Google search", "Google Business Profile", "Facebook", "Nextdoor", "Yelp", "Angi", "Thumbtack", "Referral", "Repeat customer", "Truck or yard sign"] as const;

const nameInput = z.string().trim().min(1, "Give the source a name").max(60, "Keep it under 60 characters");

function ownerOf(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change lead sources");
}

async function kindOf(companyId: string) {
  return (await db.company.findUniqueOrThrow({ where: { id: companyId }, select: { kind: true } })).kind;
}

/** Records using each name: leads (Degree) or deals (that company). Case-insensitive. */
async function usage(companyId: string, names: string[]) {
  if (!names.length) return new Map<string, number>();
  const kind = await kindOf(companyId);
  const rows =
    kind === "service"
      ? await db.lead.groupBy({ by: ["heardFrom"], where: { heardFrom: { not: "" } }, _count: true })
      : await db.deal.groupBy({ by: ["source"], where: { companyId, source: { not: "" } }, _count: true });
  const counts = new Map<string, number>();
  for (const r of rows) {
    const key = ("heardFrom" in r ? r.heardFrom : r.source).toLowerCase();
    counts.set(key, (counts.get(key) ?? 0) + r._count);
  }
  return new Map(names.map((n) => [n, counts.get(n.toLowerCase()) ?? 0]));
}

export async function listLeadSources(actor: Actor, companyId: string, opts: { includeInactive?: boolean; withUsage?: boolean } = {}) {
  requireCompany(actor, companyId);
  const rows = await db.leadSourceName.findMany({ where: { companyId, ...(opts.includeInactive ? {} : { active: true }) }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  const used = opts.withUsage ? await usage(companyId, rows.map((r) => r.name)) : null;
  return rows.map((r) => ({ id: r.id, name: r.name, active: r.active, internal: r.internal, used: used?.get(r.name) ?? 0 }));
}

/** Adds (no id) or renames a source. A rename also renames it on the company's leads or deals. */
export async function saveLeadSource(actor: Actor, companyId: string, id: string | null, rawName: string) {
  ownerOf(actor, companyId);
  const name = nameInput.parse(rawName);
  const clash = await db.leadSourceName.findFirst({ where: { companyId, name: { equals: name, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) } });
  if (clash) throw new ValidationError(`There is already a source called ${clash.name}`);
  if (!id) {
    const last = await db.leadSourceName.aggregate({ where: { companyId }, _max: { sortOrder: true } });
    return db.leadSourceName.create({ data: { companyId, name, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
  }
  const old = await db.leadSourceName.findFirst({ where: { id, companyId } });
  if (!old) throw new NotFoundError("Source not found");
  const kind = await kindOf(companyId);
  return db.$transaction(async (tx) => {
    if (old.name !== name) {
      const was = { equals: old.name, mode: "insensitive" as const };
      if (kind === "service") await tx.lead.updateMany({ where: { heardFrom: was }, data: { heardFrom: name } });
      else await tx.deal.updateMany({ where: { companyId, source: was }, data: { source: name } });
    }
    return tx.leadSourceName.update({ where: { id }, data: { name } });
  });
}

/** Internal = only the office sees it; booking forms don't offer it. */
export async function setLeadSourceInternal(actor: Actor, companyId: string, id: string, internal: boolean) {
  ownerOf(actor, companyId);
  const { count } = await db.leadSourceName.updateMany({ where: { id, companyId }, data: { internal } });
  if (!count) throw new NotFoundError("Source not found");
}

/** Off = no longer offered on new records; records that have it keep it. */
export async function setLeadSourceActive(actor: Actor, companyId: string, id: string, active: boolean) {
  ownerOf(actor, companyId);
  const { count } = await db.leadSourceName.updateMany({ where: { id, companyId }, data: { active } });
  if (!count) throw new NotFoundError("Source not found");
}

/** Adds the usual sources the company doesn't have yet. */
export async function addUsualSources(actor: Actor, companyId: string) {
  ownerOf(actor, companyId);
  const have = new Set((await db.leadSourceName.findMany({ where: { companyId }, select: { name: true } })).map((r) => r.name.toLowerCase()));
  const last = (await db.leadSourceName.aggregate({ where: { companyId }, _max: { sortOrder: true } }))._max.sortOrder ?? -1;
  const add = USUAL_SOURCES.filter((n) => !have.has(n.toLowerCase()));
  await db.leadSourceName.createMany({ data: add.map((name, i) => ({ companyId, name, sortOrder: last + 1 + i })) });
  return add.length;
}

/** For saving a lead's "Heard about us": blank, or one of the company's names (spelled as in Settings). Old values stay. */
export async function heardFromValue(companyId: string, raw: string | undefined, current = "") {
  const v = (raw ?? "").trim();
  if (!v || v === current) return v;
  const match = await db.leadSourceName.findFirst({ where: { companyId, name: { equals: v, mode: "insensitive" } } });
  if (!match) throw new ValidationError(`"${v}" isn't one of the lead sources in Settings`);
  return match.name;
}
