"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireUser } from "@/lib/session";
import { parseDollars } from "@/lib/money";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/services/actor";
import { adjustPrices, applyPriceBookImport, planPriceBookImport, savePriceBookItem, setPriceBookItemActive, type PriceAdjust } from "@/lib/services/pricebook";

export type PriceBookState = { error?: string; savedId?: string; at?: number } | undefined;

export async function savePriceBookItemAction(_prev: PriceBookState, fd: FormData): Promise<PriceBookState> {
  const user = await requireUser();
  const s = (k: string) => String(fd.get(k) ?? "");
  try {
    const priceCents = parseDollars(s("price"));
    if (priceCents == null) throw new ValidationError("Price must be a dollar amount, e.g. 125 or 89.50");
    const costCents = s("cost").trim() ? parseDollars(s("cost")) : null;
    if (s("cost").trim() && costCents == null) throw new ValidationError("Cost must be a dollar amount");
    const item = await savePriceBookItem(user, {
      id: s("id") || undefined,
      trade: (s("trade") || null) as never,
      category: s("category") as never,
      name: s("name"),
      description: s("description"),
      sku: s("sku"),
      unit: s("unit") || "ea",
      costCents,
      priceCents,
    });
    revalidatePath("/pricebook");
    return { savedId: item.id, at: Date.now() };
  } catch (err) {
    if (err instanceof z.ZodError) return { error: err.issues[0]?.message };
    if (err instanceof ValidationError || err instanceof ForbiddenError || err instanceof NotFoundError) return { error: err.message };
    console.error(err);
    return { error: "Something went wrong." };
  }
}

export async function setActiveAction(id: string, active: boolean) {
  const user = await requireUser();
  await setPriceBookItemActive(user, id, active);
  revalidatePath("/pricebook");
}

export type ToolResult<T> = { ok: true; data: T } | { ok: false; error: string };

async function run<T>(fn: () => Promise<T>): Promise<ToolResult<T>> {
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    if (err instanceof ValidationError || err instanceof ForbiddenError || err instanceof NotFoundError) return { ok: false, error: err.message };
    console.error(err);
    return { ok: false, error: "Something went wrong." };
  }
}

const MAX_CSV = 1_000_000;

export async function previewImportAction(text: string) {
  const user = await requireUser();
  return run(async () => {
    if (text.length > MAX_CSV) throw new ValidationError("That file is over 1 MB.");
    const plan = await planPriceBookImport(user, text);
    return {
      add: plan.rows.filter((r) => r.action === "add").map((r) => ({ row: r.row, name: r.name })),
      update: plan.rows.filter((r) => r.action === "update").map((r) => ({ row: r.row, name: r.name, changes: r.changes })),
      same: plan.rows.filter((r) => r.action === "same").length,
      errors: plan.errors,
    };
  });
}

export async function applyImportAction(text: string) {
  const user = await requireUser();
  return run(async () => {
    if (text.length > MAX_CSV) throw new ValidationError("That file is over 1 MB.");
    const r = await applyPriceBookImport(user, text);
    revalidatePath("/pricebook");
    return r;
  });
}

export async function adjustPricesAction(opts: PriceAdjust, apply: boolean) {
  const user = await requireUser();
  return run(async () => {
    const r = await adjustPrices(user, { percent: Number(opts.percent), trade: opts.trade || "all", category: opts.category || "all", round: opts.round === "dollar" ? "dollar" : "cent" }, apply);
    if (apply) revalidatePath("/pricebook");
    return r;
  });
}
