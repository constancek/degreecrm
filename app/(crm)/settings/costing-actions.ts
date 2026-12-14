"use server";

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { setCostingIncludesTax } from "@/lib/services/costing-settings";
import { requireOffice } from "@/lib/session";

export async function saveCostingAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await setCostingIncludesTax(user, companyId, fd.get("price") === "with_tax");
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  revalidatePath("/reports");
  return { ok: "Saved" };
}
