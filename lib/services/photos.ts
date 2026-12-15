// Site photos (Photos, CompanyCam style): taken on a phone in the app, filed as Estimate (a Degree lead or a Bulldog
// deal), Project (a job, either company) or Uncategorized (filed later). Photos are private blobs streamed after the
// checks below. Who sees what:
//   owner: everything; office staff: the companies they work in;
//   techs: photos on Degree leads assigned to them, on Degree jobs they're on, and photos they took themselves.

import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { getBlobStore } from "@/lib/integrations/blob";
import { ForbiddenError, NotFoundError, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";

export const PHOTO_CATEGORIES = ["estimate", "project", "uncategorized"] as const;
export type PhotoCategory = (typeof PHOTO_CATEGORIES)[number];
export const PHOTO_CATEGORY_LABEL: Record<PhotoCategory, string> = { estimate: "Estimate", project: "Project", uncategorized: "Uncategorized" };

/** Phones shrink photos to ~1800px before upload; these caps are well above that. */
export const MAX_PHOTO = 4 * 1024 * 1024;
export const MAX_THUMB = 400 * 1024;
const IMAGE_TYPES = /^image\/(jpeg|png|webp|heic|heif)$/;

const userId = (actor: Actor) => (actor.kind === "user" ? actor.id : null);
const isTech = (actor: Actor) => actor.kind === "user" && actor.role === "tech";

async function serviceCompanyId() {
  const c = await db.company.findFirst({ where: { kind: "service" }, select: { id: true } });
  if (!c) throw new NotFoundError("No service company");
  return c.id;
}

/** Jobs a tech is on: assigned the job, assigned its lead, or has a visit on it. */
const techJob = (id: string): Prisma.JobWhereInput => ({ company: { kind: "service" }, OR: [{ assignedToId: id }, { lead: { assignedToId: id } }, { visits: { some: { techId: id } } }] });

/** The photos this person may see. */
export function photoScope(actor: Actor): Prisma.PhotoWhereInput {
  if (isOwner(actor)) return {};
  if (actor.kind !== "user") return { id: "none" };
  if (actor.role === "tech") return { OR: [{ uploadedById: actor.id }, { lead: { assignedToId: actor.id } }, { job: techJob(actor.id) }] };
  return { companyId: { in: actor.companyIds ?? [] } };
}

/** Companies this person can take photos for: their companies, or Degree for techs. */
export async function photoCompanies(actor: Actor) {
  const all = await db.company.findMany({ orderBy: { createdAt: "asc" }, select: { id: true, name: true, kind: true } });
  return all.filter((c) => canWorkIn(actor, c.id) || (isTech(actor) && c.kind === "service"));
}

const targetInput = z
  .object({
    category: z.enum(PHOTO_CATEGORIES),
    companyId: z.string().min(1),
    leadId: z.string().nullish(),
    dealId: z.string().nullish(),
    jobId: z.string().nullish(),
  })
  .superRefine((t, ctx) => {
    if (t.category === "estimate" && !t.leadId === !t.dealId) ctx.addIssue({ code: "custom", message: "Pick the estimate these photos are for" });
    if (t.category === "project" && !t.jobId) ctx.addIssue({ code: "custom", message: "Pick the project these photos are for" });
  });
export type PhotoTarget = z.input<typeof targetInput>;

/** Checks the person may file photos where asked and returns the links to store (company comes from the record). */
async function resolveTarget(actor: Actor, raw: PhotoTarget) {
  const t = targetInput.parse(raw);
  const none = { leadId: null, dealId: null, jobId: null };
  if (t.category === "uncategorized") {
    if (!(await photoCompanies(actor)).some((c) => c.id === t.companyId)) throw new ForbiddenError("You don't have access to that company");
    return { category: t.category, companyId: t.companyId, ...none };
  }
  if (t.category === "estimate" && t.leadId) {
    const me = userId(actor);
    const lead = await db.lead.findFirst({ where: { id: t.leadId, ...(isOwner(actor) || canWorkIn(actor, await serviceCompanyId()) ? {} : { assignedToId: me ?? "none" }) }, select: { id: true } });
    if (!lead) throw new NotFoundError("Estimate not found");
    return { category: t.category, companyId: await serviceCompanyId(), ...none, leadId: lead.id };
  }
  if (t.category === "estimate") {
    const deal = await db.deal.findUnique({ where: { id: t.dealId! }, select: { id: true, companyId: true } });
    if (!deal || !canWorkIn(actor, deal.companyId)) throw new NotFoundError("Estimate not found");
    return { category: t.category, companyId: deal.companyId, ...none, dealId: deal.id };
  }
  const me = userId(actor);
  const job = await db.job.findFirst({ where: { id: t.jobId!, ...(isTech(actor) ? techJob(me!) : {}) }, select: { id: true, companyId: true } });
  if (!job || (!isTech(actor) && !canWorkIn(actor, job.companyId))) throw new NotFoundError("Project not found");
  return { category: t.category, companyId: job.companyId, ...none, jobId: job.id };
}

type Image = { type: string; bytes: Buffer };

/**
 * Saves one photo from the phone. `clientId` is made on the phone: a retried upload (the signal dropped after the
 * server saved it) returns the photo already saved instead of making a second one.
 */
export async function addPhoto(actor: Actor, input: PhotoTarget & { clientId: string; takenAt: Date; photo: Image; thumb: Image; note?: string }) {
  if (actor.kind !== "user") throw new ForbiddenError("Sign in first");
  if (!/^[\w-]{8,64}$/.test(input.clientId)) throw new ValidationError("Bad photo id");
  const again = await db.photo.findUnique({ where: { clientId: input.clientId } });
  if (again) {
    if (again.uploadedById !== actor.id) throw new ValidationError("Bad photo id");
    return again;
  }
  for (const [img, max, what] of [[input.photo, MAX_PHOTO, "Photos"], [input.thumb, MAX_THUMB, "Thumbnails"]] as const) {
    if (!img.bytes.length) throw new ValidationError("The photo is empty");
    if (img.bytes.length > max) throw new ValidationError(`${what} can be up to ${Math.round(max / 1024 / 1024 * 10) / 10} MB`);
    if (!IMAGE_TYPES.test(img.type)) throw new ValidationError("Photos only");
  }
  const target = await resolveTarget(actor, input);
  const now = new Date();
  // A phone clock can be off; never in the future, never before 2000.
  const takenAt = Number.isNaN(input.takenAt.getTime()) || input.takenAt > now || input.takenAt.getFullYear() < 2000 ? now : input.takenAt;
  const base = `photos/${target.companyId}/${now.toISOString().slice(0, 7)}/${randomToken(12)}`;
  const ext = (t: string) => t.split("/")[1]!.replace("jpeg", "jpg");
  const blobPath = `${base}.${ext(input.photo.type)}`;
  const thumbPath = `${base}-thumb.${ext(input.thumb.type)}`;
  const store = getBlobStore();
  await store.put(blobPath, input.photo.bytes, input.photo.type);
  await store.put(thumbPath, input.thumb.bytes, input.thumb.type);
  try {
    return await db.photo.create({
      data: {
        ...target,
        blobPath,
        thumbPath,
        contentType: input.photo.type,
        size: input.photo.bytes.length,
        takenAt,
        uploadedById: actor.id,
        uploadedByName: actor.name ?? "",
        clientId: input.clientId,
        note: (input.note ?? "").trim().slice(0, 500),
      },
    });
  } catch (e) {
    // Two copies of the same upload at once: keep the first, drop this one's files.
    await Promise.all([store.del(blobPath), store.del(thumbPath)]);
    const first = await db.photo.findUnique({ where: { clientId: input.clientId } });
    if (first) return first;
    throw e;
  }
}

/** Photos a customer added to a Bulldog booking form: filed on its deal, from the customer (no staff user). */
export async function storeRequestPhotos(companyId: string, dealId: string, from: string, photos: { photo: Image; thumb: Image }[], idBase: string) {
  const store = getBlobStore();
  const now = new Date();
  for (const [n, p] of photos.entries()) {
    if (!IMAGE_TYPES.test(p.photo.type) || !IMAGE_TYPES.test(p.thumb.type) || !p.photo.bytes.length || p.thumb.bytes.length > MAX_THUMB) continue;
    const base = `photos/${companyId}/${now.toISOString().slice(0, 7)}/${randomToken(12)}`;
    const ext = (t: string) => t.split("/")[1]!.replace("jpeg", "jpg");
    const blobPath = `${base}.${ext(p.photo.type)}`;
    const thumbPath = `${base}-thumb.${ext(p.thumb.type)}`;
    await store.put(blobPath, p.photo.bytes, p.photo.type);
    await store.put(thumbPath, p.thumb.bytes, p.thumb.type);
    await db.photo.create({ data: { companyId, category: "estimate", dealId, blobPath, thumbPath, contentType: p.photo.type, size: p.photo.bytes.length, takenAt: now, uploadedByName: `${from} (customer)`, clientId: `${idBase}-${n}` } });
  }
}

const listInclude = {
  lead: { select: { id: true, title: true, customer: { select: { name: true } } } },
  deal: { select: { id: true, title: true, customer: { select: { name: true } } } },
  job: { select: { id: true, title: true, number: true, customer: { select: { name: true } }, lead: { select: { customer: { select: { name: true } } } } } },
} satisfies Prisma.PhotoInclude;
type Linked = Prisma.PhotoGetPayload<{ include: typeof listInclude }>;

/** Unfiled = Uncategorized, or filed on a record that was since deleted. */
const UNFILED: Prisma.PhotoWhereInput = { OR: [{ category: "uncategorized" }, { leadId: null, dealId: null, jobId: null }] };

export function photoCategoryOf(p: { category: string; leadId: string | null; dealId: string | null; jobId: string | null }): PhotoCategory {
  return p.leadId || p.dealId || p.jobId ? (p.category as PhotoCategory) : "uncategorized";
}

/** What a photo is filed on, for captions: "Kitchen remodel · Pat Lee". */
export function photoPlace(p: Linked): { label: string; href: string | null } {
  const who = (n?: string | null) => (n ? ` · ${n}` : "");
  if (p.lead) return { label: `${p.lead.title}${who(p.lead.customer.name)}`, href: `/leads/${p.lead.id}` };
  if (p.deal) return { label: `${p.deal.title}${who(p.deal.customer.name)}`, href: `/sales/${p.deal.id}` };
  if (p.job) return { label: `${p.job.number ? `#${p.job.number} ` : ""}${p.job.title}${who(p.job.customer?.name ?? p.job.lead?.customer.name)}`, href: `/jobs/${p.job.id}` };
  return { label: "Uncategorized", href: null };
}

export type PhotoFilter = { companyId?: string; category?: PhotoCategory; leadId?: string; dealId?: string; jobId?: string; take?: number };

export async function listPhotos(actor: Actor, f: PhotoFilter = {}) {
  const where: Prisma.PhotoWhereInput = {
    AND: [
      photoScope(actor),
      f.companyId ? { companyId: f.companyId } : {},
      f.leadId ? { leadId: f.leadId } : {},
      f.dealId ? { dealId: f.dealId } : {},
      f.jobId ? { jobId: f.jobId } : {},
      f.category === "uncategorized" ? UNFILED : f.category ? { category: f.category, NOT: { leadId: null, dealId: null, jobId: null } } : {},
    ],
  };
  const [photos, total] = await Promise.all([
    db.photo.findMany({ where, include: listInclude, orderBy: [{ takenAt: "desc" }, { id: "desc" }], take: Math.min(f.take ?? 120, 1000) }),
    db.photo.count({ where }),
  ]);
  return { photos, total };
}

/** How many photos per tab, for the tab labels. */
export async function photoCounts(actor: Actor, companyId?: string) {
  const base: Prisma.PhotoWhereInput = { AND: [photoScope(actor), companyId ? { companyId } : {}] };
  const filed = { NOT: { leadId: null, dealId: null, jobId: null } };
  const [all, estimate, project, uncategorized] = await Promise.all([
    db.photo.count({ where: base }),
    db.photo.count({ where: { AND: [base, { category: "estimate", ...filed }] } }),
    db.photo.count({ where: { AND: [base, { category: "project", ...filed }] } }),
    db.photo.count({ where: { AND: [base, UNFILED] } }),
  ]);
  return { all, estimate, project, uncategorized };
}

export async function getPhoto(actor: Actor, id: string) {
  const p = await db.photo.findFirst({ where: { AND: [{ id }, photoScope(actor)] }, include: { ...listInclude, company: { select: { id: true, name: true, kind: true } } } });
  if (!p) throw new NotFoundError("Photo not found");
  return p;
}

export async function photoImage(actor: Actor, id: string, size: "full" | "thumb") {
  const p = await getPhoto(actor, id);
  const blob = await getBlobStore().get(size === "thumb" ? p.thumbPath : p.blobPath);
  return blob ? { photo: p, blob } : null;
}

/** Files a photo somewhere else (or back to Uncategorized). It may move to the other company's record. */
export async function refilePhoto(actor: Actor, id: string, target: PhotoTarget) {
  await getPhoto(actor, id);
  const t = await resolveTarget(actor, target);
  return db.photo.update({ where: { id }, data: t });
}

export async function setPhotoNote(actor: Actor, id: string, note: string) {
  await getPhoto(actor, id);
  return db.photo.update({ where: { id }, data: { note: note.trim().slice(0, 500) } });
}

/** The owner, office staff of its company, or whoever took it. */
export async function deletePhoto(actor: Actor, id: string) {
  const p = await getPhoto(actor, id);
  const mine = actor.kind === "user" && p.uploadedById === actor.id;
  if (!mine && !(actor.kind === "user" && actor.role !== "tech" && canWorkIn(actor, p.companyId))) throw new ForbiddenError("Only the office or whoever took it can delete a photo");
  await db.photo.delete({ where: { id } });
  const store = getBlobStore();
  await Promise.all([store.del(p.blobPath), store.del(p.thumbPath)]);
}

export type PhotoChoice = { value: string; label: string; sub: string };

/**
 * What photos can be filed on, newest activity first: estimates (Degree leads / Bulldog deals) and projects (jobs).
 * `value` is "lead:<id>", "deal:<id>" or "job:<id>".
 */
export async function photoTargets(actor: Actor, companyId: string): Promise<{ estimates: PhotoChoice[]; projects: PhotoChoice[] }> {
  const company = (await photoCompanies(actor)).find((c) => c.id === companyId);
  if (!company) throw new ForbiddenError("You don't have access to that company");
  const me = userId(actor) ?? "none";
  const tech = isTech(actor);
  const take = 300;
  const jobs = await db.job.findMany({
    where: { companyId, status: { not: "cancelled" }, ...(tech ? techJob(me) : {}) },
    orderBy: { updatedAt: "desc" },
    take,
    select: { id: true, title: true, number: true, status: true, customer: { select: { name: true } }, lead: { select: { customer: { select: { name: true } } } } },
  });
  const projects = jobs.map((j) => ({ value: `job:${j.id}`, label: `${j.number ? `#${j.number} ` : ""}${j.title}`, sub: j.customer?.name ?? j.lead?.customer.name ?? "" }));
  if (company.kind === "service") {
    const leads = await db.lead.findMany({
      where: { stage: { not: "lost" }, ...(tech || !canWorkIn(actor, companyId) ? { assignedToId: me } : {}) },
      orderBy: { lastActivityAt: "desc" },
      take,
      select: { id: true, title: true, customer: { select: { name: true } } },
    });
    return { estimates: leads.map((l) => ({ value: `lead:${l.id}`, label: l.title, sub: l.customer.name })), projects };
  }
  const deals = await db.deal.findMany({
    where: { companyId, stage: { not: "won" } },
    orderBy: { updatedAt: "desc" },
    take,
    select: { id: true, title: true, customer: { select: { name: true } } },
  });
  return { estimates: deals.map((d) => ({ value: `deal:${d.id}`, label: d.title, sub: d.customer.name })), projects };
}

/** "lead:<id>" etc. -> the link fields. */
export function parseTargetValue(category: PhotoCategory, value: string | null | undefined): Pick<PhotoTarget, "leadId" | "dealId" | "jobId"> {
  if (category === "uncategorized" || !value) return {};
  const [kind, id] = value.split(":");
  if (!id) return {};
  if (kind === "lead") return { leadId: id };
  if (kind === "deal") return { dealId: id };
  if (kind === "job") return { jobId: id };
  return {};
}

/** One record as a picker choice ("job:<id>"), after checking this person may file photos on it; null otherwise. */
export async function photoChoice(actor: Actor, value: string): Promise<{ category: PhotoCategory; companyId: string; choice: PhotoChoice } | null> {
  const [kind] = value.split(":");
  const category: PhotoCategory = kind === "job" ? "project" : "estimate";
  const links = parseTargetValue(category, value);
  if (!links.leadId && !links.dealId && !links.jobId) return null;
  try {
    const t = await resolveTarget(actor, { category, companyId: "-", ...links });
    if (t.leadId) {
      const l = await db.lead.findUniqueOrThrow({ where: { id: t.leadId }, select: { title: true, customer: { select: { name: true } } } });
      return { category, companyId: t.companyId, choice: { value, label: l.title, sub: l.customer.name } };
    }
    if (t.dealId) {
      const d = await db.deal.findUniqueOrThrow({ where: { id: t.dealId }, select: { title: true, customer: { select: { name: true } } } });
      return { category, companyId: t.companyId, choice: { value, label: d.title, sub: d.customer.name } };
    }
    const j = await db.job.findUniqueOrThrow({ where: { id: t.jobId! }, select: { title: true, number: true, customer: { select: { name: true } }, lead: { select: { customer: { select: { name: true } } } } } });
    return { category, companyId: t.companyId, choice: { value, label: `${j.number ? `#${j.number} ` : ""}${j.title}`, sub: j.customer?.name ?? j.lead?.customer.name ?? "" } };
  } catch {
    return null;
  }
}
