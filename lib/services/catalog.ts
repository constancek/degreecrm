// The Products / Services page (Bulldog, DripJobs "Products & Services"): filters, sorting, bulk changes, duplicate, categories.
// Adding and editing one item: saveCatalogItem in quotes.ts. Proposals copy what they use, so nothing here changes a proposal.

import { z } from "zod";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { NotFoundError, ValidationError, type Actor } from "./actor";
import { requireCompany } from "./companies";

export const CATALOG_SORTS = { name: "Product / service", kind: "Type", category: "Category", sku: "SKU", unitCents: "Price", active: "Status", taxable: "Taxable" } as const;
export type CatalogSort = keyof typeof CATALOG_SORTS;
export type CatalogFilter = { q: string; kind: "" | "product" | "service"; category: string; taxable: "" | "yes" | "no"; status: "" | "active" | "inactive"; sort: CatalogSort; desc: boolean };
/** The category filter's value for items without one. */
export const NO_CATEGORY = "none";

const oneOf = <T extends string>(v: string | undefined, all: readonly T[]): T | "" => (all.includes(v as T) ? (v as T) : "");

export function parseCatalogFilter(sp: Record<string, string | string[] | undefined>): CatalogFilter {
  const s = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string).trim() : "");
  return {
    q: s("q"),
    kind: oneOf(s("kind"), ["product", "service"] as const),
    category: s("category"),
    taxable: oneOf(s("taxable"), ["yes", "no"] as const),
    status: oneOf(s("status"), ["active", "inactive"] as const),
    sort: Object.hasOwn(CATALOG_SORTS, s("sort")) ? (s("sort") as CatalogSort) : "name",
    desc: s("dir") === "desc",
  };
}

/** The filters as address parameters, defaults left out. */
export function catalogQuery(f: CatalogFilter) {
  return new URLSearchParams(Object.entries({ q: f.q, kind: f.kind, category: f.category, taxable: f.taxable, status: f.status, sort: f.sort === "name" ? "" : f.sort, dir: f.desc ? "desc" : "" }).filter(([, v]) => v));
}

export async function catalogRows(actor: Actor, companyId: string, f: CatalogFilter, ids?: string[]) {
  requireCompany(actor, companyId);
  const has = { contains: f.q, mode: "insensitive" } as const;
  const where: Prisma.CatalogItemWhereInput = ids?.length
    ? { companyId, id: { in: ids } }
    : {
        companyId,
        ...(f.q ? { OR: [{ name: has }, { sku: has }, { category: has }, { manufacturer: has }, { description: has }] } : {}),
        ...(f.kind ? { kind: f.kind } : {}),
        ...(f.category ? { category: f.category === NO_CATEGORY ? "" : f.category } : {}),
        ...(f.taxable ? { taxable: f.taxable === "yes" } : {}),
        ...(f.status ? { active: f.status === "active" } : {}),
      };
  return db.catalogItem.findMany({ where, orderBy: [{ [f.sort]: f.desc ? "desc" : "asc" }, { name: "asc" }, { id: "asc" }] });
}

/** Every category in use, with how many items have it. */
export async function catalogCategories(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const rows = await db.catalogItem.groupBy({ by: ["category"], where: { companyId, category: { not: "" } }, _count: true, orderBy: { category: "asc" } });
  return rows.map((r) => ({ name: r.category, count: r._count }));
}

const categoryName = z.string().trim().max(60, "Keep the category under 60 characters");

/** The category spelled as it already is in the list, so "tile" and "Tile" don't become two. */
export async function catalogCategoryValue(companyId: string, raw: string) {
  const name = categoryName.parse(raw);
  if (!name) return "";
  const same = await db.catalogItem.findFirst({ where: { companyId, category: { equals: name, mode: "insensitive" } }, select: { category: true } });
  return same?.category ?? name;
}

/** Renames a category on all its items; a name that exists joins the two, a blank one leaves them without a category. */
export async function renameCategory(actor: Actor, companyId: string, from: string, to: string) {
  requireCompany(actor, companyId);
  if (!from) throw new ValidationError("Pick a category");
  const name = categoryName.parse(to);
  const target = name.toLowerCase() === from.toLowerCase() ? name : await catalogCategoryValue(companyId, name);
  const { count } = await db.catalogItem.updateMany({ where: { companyId, category: from }, data: { category: target } });
  if (!count) throw new NotFoundError("That category isn't used anymore");
  return count;
}

const bulkInput = z.object({
  kind: z.enum(["", "product", "service"]),
  category: z.string().nullable(),
  taxable: z.enum(["", "yes", "no"]),
  status: z.enum(["", "active", "inactive"]),
});
export type BulkCatalogInput = z.input<typeof bulkInput>;

/** Changes the picked items: only the fields given ("" / null = leave as is; category "" = no category). */
export async function bulkCatalog(actor: Actor, companyId: string, ids: string[], raw: BulkCatalogInput) {
  requireCompany(actor, companyId);
  if (!ids.length) throw new ValidationError("Tick at least one product or service");
  const v = bulkInput.parse(raw);
  const data: Prisma.CatalogItemUpdateManyMutationInput = {
    ...(v.kind ? { kind: v.kind } : {}),
    ...(v.category === null ? {} : { category: await catalogCategoryValue(companyId, v.category) }),
    ...(v.taxable ? { taxable: v.taxable === "yes" } : {}),
    ...(v.status ? { active: v.status === "active" } : {}),
  };
  if (!Object.keys(data).length) throw new ValidationError("Pick something to change");
  return (await db.catalogItem.updateMany({ where: { companyId, id: { in: ids } }, data })).count;
}

export async function duplicateCatalogItem(actor: Actor, companyId: string, id: string) {
  requireCompany(actor, companyId);
  const c = await db.catalogItem.findFirst({ where: { id, companyId } });
  if (!c) throw new NotFoundError("Item not found");
  // A SKU belongs to one item.
  return db.catalogItem.create({
    data: { companyId, name: `${c.name.slice(0, 193)} (copy)`, description: c.description, unit: c.unit, unitCents: c.unitCents, taxable: c.taxable, kind: c.kind, active: c.active, category: c.category, manufacturer: c.manufacturer },
  });
}
