import { z } from "zod";
import { db } from "@/lib/db";
import { TRADES, TRADE_IDS, tradeLabel } from "@/lib/stages";
import { parseCsv } from "@/lib/csv";
import { parseDollars } from "@/lib/money";
import type { Trade } from "@/generated/prisma/enums";
import type { Prisma } from "@/generated/prisma/client";
import { ForbiddenError, NotFoundError, ValidationError, isOwner, type Actor } from "./actor";

export const PRICE_CATEGORIES = ["equipment", "material", "labor", "fee"] as const;

export async function listPriceBook(opts: { trade?: Trade | null; query?: string; includeInactive?: boolean } = {}) {
  const where: Prisma.PriceBookItemWhereInput = {
    ...(opts.includeInactive ? {} : { active: true }),
    // A trade's price book includes the items shared by every trade.
    ...(opts.trade ? { OR: [{ trade: opts.trade }, { trade: null }] } : {}),
    ...(opts.query?.trim()
      ? {
          AND: [
            {
              OR: [
                { name: { contains: opts.query.trim(), mode: "insensitive" } },
                { description: { contains: opts.query.trim(), mode: "insensitive" } },
                { sku: { contains: opts.query.trim(), mode: "insensitive" } },
              ],
            },
          ],
        }
      : {}),
  };
  return db.priceBookItem.findMany({
    where,
    orderBy: [{ trade: "asc" }, { category: "asc" }, { name: "asc" }],
    take: 1000,
  });
}

export const priceBookItemInput = z.object({
  id: z.string().optional(),
  trade: z.enum(TRADE_IDS).nullable(),
  category: z.enum(PRICE_CATEGORIES),
  name: z.string().trim().min(1, "Name is required").max(200),
  description: z
    .string()
    .trim()
    .max(1000)
    .optional()
    .transform((v) => v || null),
  sku: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => v || null),
  unit: z.string().trim().min(1).max(20).default("ea"),
  costCents: z.number().int().min(0).nullable(),
  priceCents: z.number().int().min(1, "Price must be more than $0"),
});

export async function savePriceBookItem(actor: Actor, raw: z.input<typeof priceBookItemInput>) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can edit the price book");
  const { id, ...data } = priceBookItemInput.parse(raw);
  if (id) {
    const found = await db.priceBookItem.findUnique({ where: { id } });
    if (!found) throw new NotFoundError("Price book item not found");
    return db.priceBookItem.update({ where: { id }, data });
  }
  return db.priceBookItem.create({ data });
}

export async function setPriceBookItemActive(actor: Actor, id: string, active: boolean) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can edit the price book");
  return db.priceBookItem.update({ where: { id }, data: { active } });
}

// ---- Spreadsheet in and out, and bulk price changes (owner) ----------------------------------------------

const CSV_HEAD = ["Name", "Trade", "Category", "SKU", "Unit", "Cost", "Price", "Description", "Active"];
const dollarsText = (c: number | null) => (c == null ? "" : (c / 100).toFixed(2));

/** The whole price book, inactive items included, in the same columns the import reads. */
export async function priceBookRows(): Promise<string[][]> {
  const items = await listPriceBook({ includeInactive: true });
  return [CSV_HEAD, ...items.map((i) => [i.name, i.trade ? tradeLabel(i.trade) : "All", i.category, i.sku ?? "", i.unit, dollarsText(i.costCents), dollarsText(i.priceCents), i.description ?? "", i.active ? "yes" : "no"])];
}

export type PriceImportRow = { row: number; name: string; action: "add" | "update" | "same"; id?: string; changes: string[]; data: z.output<typeof priceBookItemInput> & { active: boolean } };
export type PriceImportPlan = { rows: PriceImportRow[]; errors: { row: number; message: string }[] };

function tradeOf(v: string): Trade | null | undefined {
  const s = v.trim().toLowerCase();
  if (!s || s === "all" || s === "any") return null;
  return TRADES.find((t) => t.id === s || t.label.toLowerCase() === s)?.id;
}

/** Reads a CSV with the export's columns (Name and Price required). Matches by SKU when there is one, otherwise by name and trade. */
export async function planPriceBookImport(actor: Actor, text: string): Promise<PriceImportPlan> {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can edit the price book");
  const [head, ...lines] = parseCsv(text);
  if (!head) throw new ValidationError("That file is empty.");
  const col = (name: string) => head.findIndex((h) => h.trim().toLowerCase() === name.toLowerCase());
  const at = Object.fromEntries(CSV_HEAD.map((h) => [h, col(h)])) as Record<(typeof CSV_HEAD)[number], number>;
  if (at.Name < 0 || at.Price < 0) throw new ValidationError("The first row needs at least a Name and a Price column (download the price book to see the layout).");
  if (lines.length > 2000) throw new ValidationError("That's more than 2,000 rows. Split the file.");
  const existing = await db.priceBookItem.findMany();
  const bySku = new Map(existing.filter((e) => e.sku).map((e) => [e.sku!.toLowerCase(), e]));
  const byName = new Map(existing.map((e) => [`${e.name.toLowerCase()}|${e.trade ?? ""}`, e]));
  const plan: PriceImportPlan = { rows: [], errors: [] };
  const seen = new Set<string>();
  lines.forEach((cells, i) => {
    const row = i + 2;
    const get = (h: (typeof CSV_HEAD)[number]) => (at[h] >= 0 ? (cells[at[h]] ?? "").trim().replace(/^'(?=[=+\-@])/, "") : "");
    const trade = tradeOf(get("Trade"));
    if (trade === undefined) return plan.errors.push({ row, message: `Trade "${get("Trade")}" isn't HVAC, Plumbing, Electrical or All` });
    const category = (get("Category").toLowerCase() || "material") as (typeof PRICE_CATEGORIES)[number];
    if (!PRICE_CATEGORIES.includes(category)) return plan.errors.push({ row, message: `Category "${get("Category")}" isn't one of ${PRICE_CATEGORIES.join(", ")}` });
    const priceCents = parseDollars(get("Price"));
    if (priceCents == null || priceCents < 1) return plan.errors.push({ row, message: `Price "${get("Price")}" isn't a dollar amount` });
    const costCents = get("Cost") ? parseDollars(get("Cost")) : null;
    if (get("Cost") && costCents == null) return plan.errors.push({ row, message: `Cost "${get("Cost")}" isn't a dollar amount` });
    const parsed = priceBookItemInput.safeParse({ trade, category, name: get("Name"), description: get("Description"), sku: get("SKU"), unit: get("Unit") || "ea", costCents, priceCents });
    if (!parsed.success) return plan.errors.push({ row, message: parsed.error.issues[0]?.message ?? "Not valid" });
    const active = !/^(no|false|0|inactive)$/i.test(get("Active"));
    const data = { ...parsed.data, active };
    const key = data.sku ? `sku:${data.sku.toLowerCase()}` : `name:${data.name.toLowerCase()}|${data.trade ?? ""}`;
    if (seen.has(key)) return plan.errors.push({ row, message: `${data.name} is in the file twice` });
    seen.add(key);
    const match = (data.sku && bySku.get(data.sku.toLowerCase())) || byName.get(`${data.name.toLowerCase()}|${data.trade ?? ""}`);
    if (!match) return plan.rows.push({ row, name: data.name, action: "add", changes: [], data });
    const changes: string[] = [];
    if (match.name !== data.name) changes.push("name");
    if (match.trade !== data.trade) changes.push("trade");
    if (match.category !== data.category) changes.push("category");
    if ((match.sku ?? null) !== data.sku) changes.push("SKU");
    if (match.unit !== data.unit) changes.push("unit");
    if (match.costCents !== data.costCents) changes.push("cost");
    if (match.priceCents !== data.priceCents) changes.push(`price ${dollarsText(match.priceCents)} → ${dollarsText(data.priceCents)}`);
    if ((match.description ?? null) !== data.description) changes.push("description");
    if (match.active !== data.active) changes.push(data.active ? "turned on" : "turned off");
    plan.rows.push({ row, name: data.name, action: changes.length ? "update" : "same", id: match.id, changes, data });
  });
  return plan;
}

/** Applies the rows that read cleanly; rows with errors are skipped (the preview lists them). */
export async function applyPriceBookImport(actor: Actor, text: string) {
  const plan = await planPriceBookImport(actor, text);
  const todo = plan.rows.filter((r) => r.action !== "same");
  await db.$transaction(todo.map((r) => (r.id ? db.priceBookItem.update({ where: { id: r.id }, data: r.data }) : db.priceBookItem.create({ data: r.data }))));
  return { added: todo.filter((r) => r.action === "add").length, updated: todo.filter((r) => r.action === "update").length, skipped: plan.errors.length };
}

export type PriceAdjust = { percent: number; trade?: Trade | "all" | null; category?: (typeof PRICE_CATEGORIES)[number] | "all" | null; round: "cent" | "dollar" };

/** Raises (or lowers) the price of active items by a percent, optionally one trade or category. `apply` false = preview. */
export async function adjustPrices(actor: Actor, opts: PriceAdjust, apply: boolean) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can edit the price book");
  if (!Number.isFinite(opts.percent) || opts.percent === 0 || opts.percent < -50 || opts.percent > 100) throw new ValidationError("Enter a percent between -50 and 100 (not 0).");
  const items = await db.priceBookItem.findMany({
    where: { active: true, ...(opts.trade && opts.trade !== "all" ? { trade: opts.trade } : {}), ...(opts.category && opts.category !== "all" ? { category: opts.category } : {}) },
    orderBy: { name: "asc" },
  });
  const next = (c: number) => {
    const raw = c * (1 + opts.percent / 100);
    return Math.max(1, opts.round === "dollar" ? Math.round(raw / 100) * 100 : Math.round(raw));
  };
  const changes = items.map((i) => ({ id: i.id, name: i.name, from: i.priceCents, to: next(i.priceCents) })).filter((c) => c.to !== c.from);
  if (apply) await db.$transaction(changes.map((c) => db.priceBookItem.update({ where: { id: c.id }, data: { priceCents: c.to } })));
  return { count: changes.length, examples: changes.slice(0, 5) };
}
