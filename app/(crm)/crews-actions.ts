"use server";

// Bulldog crews (Settings -> Crews, owner): add, edit, delete.

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { deleteCrew, saveCrew } from "@/lib/services/crews";

export async function saveCrewAction(companyId: string, id: string | null, _p: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await saveCrew(user, companyId, id, { name: String(fd.get("name") ?? ""), color: String(fd.get("color") ?? "") as "purple" });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  return { ok: id ? "Crew saved." : "Crew added." };
}

export async function deleteCrewAction(companyId: string, id: string) {
  const user = await requireOffice();
  try {
    await deleteCrew(user, companyId, id);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
}
