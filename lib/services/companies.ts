// The businesses in this CRM (Degree = service, Bulldog = remodel) and who can work in each.
// `getCompany()` in company.ts is something else: Degree's customer-facing profile (logo, phone, deposit rule).

import { db, type Tx } from "@/lib/db";
import { getBlobStore } from "@/lib/integrations/blob";
import { ForbiddenError, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";

export async function listCompanies(actor: Actor) {
  const all = await db.company.findMany({ orderBy: { createdAt: "asc" } });
  // Same createdAt for the two seeded rows: service company first.
  return all.filter((c) => canWorkIn(actor, c.id)).sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "service" ? -1 : 1));
}
export type CompanyRow = Awaited<ReturnType<typeof listCompanies>>[number];

export function requireCompany(actor: Actor, companyId: string) {
  if (!canWorkIn(actor, companyId)) throw new ForbiddenError("You don't have access to that company");
}

/** Hands out the next number in a sequence. One statement, so two people saving at once never get the same one. */
export async function nextNumber(tx: Tx, key: string, start = 1001): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO "Counter" ("key", "value") VALUES (${key}, ${start})
    ON CONFLICT ("key") DO UPDATE SET "value" = "Counter"."value" + 1
    RETURNING "value"`;
  return rows[0]!.value;
}

const LOGO_TYPES = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"],
]);

/** A company's logo for its invoices and proposals: PNG/JPEG/WebP up to 2 MB (SVG refused: it can carry scripts). Owner only. */
export async function saveCompanyLogo(actor: Actor, companyId: string, file: { body: Buffer; contentType: string }) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change settings");
  const ext = LOGO_TYPES.get(file.contentType);
  if (!ext) throw new ValidationError("Logo must be a PNG, JPEG or WebP image");
  if (file.body.length > 2 * 1024 * 1024) throw new ValidationError("Logo must be 2 MB or smaller");
  const c = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  const logoPath = `brand/${companyId}/logo-${c.logoVersion + 1}.${ext}`;
  await getBlobStore().put(logoPath, file.body, file.contentType);
  await db.company.update({ where: { id: companyId }, data: { logoPath, logoVersion: c.logoVersion + 1 } });
  if (c.logoPath) await getBlobStore().del(c.logoPath);
}

export async function removeCompanyLogo(actor: Actor, companyId: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change settings");
  const c = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  if (c.logoPath) await getBlobStore().del(c.logoPath);
  await db.company.update({ where: { id: companyId }, data: { logoPath: null, logoVersion: c.logoVersion + 1 } });
}

/** The logo file for /brand/logo?company=<id>; null when the company has none. */
export async function companyLogoFile(companyId: string) {
  const c = await db.company.findUnique({ where: { id: companyId }, select: { logoPath: true } });
  return c?.logoPath ? getBlobStore().get(c.logoPath) : null;
}
