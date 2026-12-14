"use server";

import { revalidatePath } from "next/cache";
import { dollars, message, type FormResult } from "@/lib/server/form";
import { saveGoals } from "@/lib/services/goals";
import { requireOffice } from "@/lib/session";

export async function saveGoalsAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await saveGoals(user, companyId, { collectedCents: dollars(fd, "collected", "Collected goal") || null, soldCents: dollars(fd, "sold", "Sold goal") || null });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/home");
  revalidatePath("/reports");
  return { ok: "Saved" };
}
