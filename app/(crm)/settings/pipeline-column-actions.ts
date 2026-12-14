"use server";

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { ALWAYS_SHOWN, setHiddenStages } from "@/lib/services/pipeline-columns";
import { STAGE_IDS } from "@/lib/stages";
import { requireOffice } from "@/lib/session";

export async function savePipelineColumnsAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const shown = new Set(fd.getAll("shown").map(String));
  try {
    await setHiddenStages(user, STAGE_IDS.filter((s) => s !== "lost" && !ALWAYS_SHOWN.includes(s) && !shown.has(s)));
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  revalidatePath("/pipeline");
  return { ok: "Saved" };
}
