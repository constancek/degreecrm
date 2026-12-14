// Owner settings for how a company's documents and proposal page look (PDF options, brand links, proposal page,
// hero / About photo) and the documents it shares with customers. Shapes and defaults: lib/company-look.ts.

import { randomUUID } from "node:crypto";
import { z } from "zod";
import { docStyleInput, docStyleOf, proposalPageOf, socialsOf } from "@/lib/company-look";
import { db } from "@/lib/db";
import { getBlobStore } from "@/lib/integrations/blob";
import { ForbiddenError, NotFoundError, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";

function owner(actor: Actor) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change settings");
}
const company = (id: string) => db.company.findUniqueOrThrow({ where: { id } });

/** The look of one company, parsed with defaults: for settings screens, print pages and the customer page. */
export async function companyLook(companyId: string) {
  const c = await company(companyId);
  return {
    website: c.website,
    reviewUrl: c.reviewUrl,
    socials: socialsOf(c.socials),
    docStyle: docStyleOf(c.docStyle),
    page: proposalPageOf(c.proposalPage),
    hero: c.heroPath ? `/brand/image?company=${c.id}&kind=hero&v=${c.brandVersion}` : null,
    aboutPhoto: c.aboutPhotoPath ? `/brand/image?company=${c.id}&kind=about&v=${c.brandVersion}` : null,
  };
}
export type CompanyLook = Awaited<ReturnType<typeof companyLook>>;

export async function saveDocStyle(actor: Actor, companyId: string, raw: unknown) {
  owner(actor);
  const docStyle = docStyleInput.parse(raw);
  await db.company.update({ where: { id: companyId }, data: { docStyle } });
}

const link = z
  .string()
  .trim()
  .max(500)
  .refine((s) => !s || /^https:\/\/[^\s]+\.[^\s]+$/i.test(s), "Links start with https://");
export async function saveBrandLinks(actor: Actor, companyId: string, raw: { website: string; reviewUrl: string; socials: Record<string, string> }) {
  owner(actor);
  const input = z.object({ website: link, reviewUrl: link, socials: z.object({ facebook: link, instagram: link, linkedin: link, x: link }) }).parse(raw);
  await db.company.update({ where: { id: companyId }, data: { website: input.website, reviewUrl: input.reviewUrl, socials: socialsOf(input.socials) } });
}

/** Section order, About Us, trust builders, social proof and the switches new proposals start with. */
export async function saveProposalPage(actor: Actor, companyId: string, raw: unknown) {
  owner(actor);
  const page = proposalPageOf(raw);
  const trustStarted = page.trust.filter((t) => t.icon || t.title || t.description);
  if (trustStarted.some((t) => !t.icon || !t.title || !t.description)) throw new ValidationError("Each trust builder you start needs an icon, a title and a description");
  if (page.about.on && !page.about.body) throw new ValidationError("Write the About us text, or turn the section off");
  await db.company.update({ where: { id: companyId }, data: { proposalPage: page } });
}

const IMAGE_TYPES = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
]);
export type BrandImage = "hero" | "about";
const pathField = (kind: BrandImage) => (kind === "hero" ? "heroPath" : "aboutPhotoPath");

/** The proposal hero banner or the About us photo: PNG/JPEG/WebP up to 4 MB. */
export async function saveBrandImage(actor: Actor, companyId: string, kind: BrandImage, file: { body: Buffer; contentType: string }) {
  owner(actor);
  const ext = IMAGE_TYPES.get(file.contentType);
  if (!ext) throw new ValidationError("The picture must be a PNG, JPEG or WebP image");
  if (file.body.length > 4 * 1024 * 1024) throw new ValidationError("The picture must be 4 MB or smaller");
  const c = await company(companyId);
  const path = `brand/${companyId}/${kind}-${c.brandVersion + 1}.${ext}`;
  await getBlobStore().put(path, file.body, file.contentType);
  const old = c[pathField(kind)];
  await db.company.update({ where: { id: companyId }, data: { [pathField(kind)]: path, brandVersion: c.brandVersion + 1 } });
  if (old) await getBlobStore().del(old);
}

export async function removeBrandImage(actor: Actor, companyId: string, kind: BrandImage) {
  owner(actor);
  const c = await company(companyId);
  const old = c[pathField(kind)];
  await db.company.update({ where: { id: companyId }, data: { [pathField(kind)]: null, brandVersion: c.brandVersion + 1 } });
  if (old) await getBlobStore().del(old);
}

/** For /brand/image (public, like the logo: customers see these on their proposal). */
export async function brandImageFile(companyId: string, kind: BrandImage) {
  const c = await db.company.findUnique({ where: { id: companyId }, select: { heroPath: true, aboutPhotoPath: true } });
  const path = kind === "hero" ? c?.heroPath : c?.aboutPhotoPath;
  return path ? getBlobStore().get(path) : null;
}

// ---------- company documents ----------

const DOC_TYPES = new Map([
  ["application/pdf", "pdf"],
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
]);

export const listCompanyDocuments = (companyId: string) => db.companyDocument.findMany({ where: { companyId }, orderBy: [{ category: "asc" }, { createdAt: "asc" }] });
export type CompanyDocumentRow = Awaited<ReturnType<typeof listCompanyDocuments>>[number];

/** A PDF or picture up to 4 MB, in one of the standard categories or the owner's own (a short name). */
export async function addCompanyDocument(actor: Actor, companyId: string, raw: { category: string; name: string }, file: { body: Buffer; contentType: string }) {
  owner(actor);
  const input = z
    .object({ category: z.string().trim().min(1, "Pick a category").max(60, "Category names are up to 60 characters"), name: z.string().trim().min(1, "Name the file").max(200) })
    .parse(raw);
  const ext = DOC_TYPES.get(file.contentType);
  if (!ext) throw new ValidationError("Documents must be a PDF or a PNG, JPEG or WebP picture");
  if (file.body.length > 4 * 1024 * 1024) throw new ValidationError("Documents must be 4 MB or smaller");
  if (file.body.length === 0) throw new ValidationError("That file is empty");
  await company(companyId);
  if ((await db.companyDocument.count({ where: { companyId } })) >= 100) throw new ValidationError("Up to 100 documents");
  const blobPath = `brand/${companyId}/docs/${randomUUID()}.${ext}`;
  await getBlobStore().put(blobPath, file.body, file.contentType);
  return db.companyDocument.create({ data: { companyId, category: input.category, name: input.name, blobPath, contentType: file.contentType, size: file.body.length } });
}

export async function deleteCompanyDocument(actor: Actor, id: string) {
  owner(actor);
  const d = await db.companyDocument.findUnique({ where: { id } });
  if (!d) throw new NotFoundError("Document not found");
  await db.companyDocument.delete({ where: { id } });
  await getBlobStore().del(d.blobPath);
}

/** The file, for staff (any company they work in) or a customer link of the same company (checked by the caller). */
export async function companyDocumentFile(id: string, companyId: string) {
  const d = await db.companyDocument.findUnique({ where: { id } });
  if (!d || d.companyId !== companyId) return null;
  const f = await getBlobStore().get(d.blobPath);
  return f ? { ...f, name: d.name, contentType: d.contentType } : null;
}

/** The file for staff: only from a company they work in. */
export async function companyDocumentForStaff(actor: Actor, id: string) {
  const d = await db.companyDocument.findUnique({ where: { id } });
  if (!d || !canWorkIn(actor, d.companyId)) return null;
  return companyDocumentFile(id, d.companyId);
}
