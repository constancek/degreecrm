"use server";

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { deletePipelineStage, movePipelineStage, savePipelineStage, type Board } from "@/lib/services/pipeline-stages";
import { requireOffice } from "@/lib/session";

function refresh() {
  revalidatePath("/settings");
  revalidatePath("/pipeline");
  revalidatePath("/sales");
}

export async function saveCustomColumnAction(companyId: string, board: Board, id: string | null, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await savePipelineStage(user, companyId, board, id, { name: String(fd.get("name") ?? ""), after: String(fd.get("after") ?? "") });
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return { ok: "Saved" };
}

export async function deleteCustomColumnAction(companyId: string, board: Board, id: string) {
  const user = await requireOffice();
  try {
    await deletePipelineStage(user, companyId, board, id);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return undefined;
}

export async function moveCustomColumnAction(companyId: string, board: Board, id: string, dir: "up" | "down") {
  const user = await requireOffice();
  try {
    await movePipelineStage(user, companyId, board, id, dir);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return undefined;
}
