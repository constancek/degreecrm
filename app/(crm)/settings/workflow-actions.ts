"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { message, type FormResult } from "@/lib/server/form";
import { savePipeline, setPipelineArchived } from "@/lib/services/pipelines";
import { deleteAutomation, saveAutomation, setAutomationActive, type Board } from "@/lib/services/automations";
import { ValidationError } from "@/lib/services/actor";
import { requireUser } from "@/lib/session";

function refresh() {
  revalidatePath("/settings");
  revalidatePath("/sales");
  revalidatePath("/automations");
}

function json(fd: FormData, key: string): unknown {
  try {
    return JSON.parse(String(fd.get(key) ?? ""));
  } catch {
    throw new ValidationError("Something in the form didn't come through. Reload and try again.");
  }
}

export async function savePipelineAction(companyId: string, id: string | null, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireUser();
  let saved: string;
  try {
    saved = await savePipeline(user, companyId, id, { name: String(fd.get("name") ?? ""), stages: json(fd, "stages") as never });
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  // Made from the Sales page: open its new tab.
  if (fd.get("openAfter") === "1") redirect(`/sales?pipeline=${saved}`);
  return { ok: "Saved" };
}

export async function setPipelineArchivedAction(companyId: string, id: string, archived: boolean) {
  const user = await requireUser();
  try {
    await setPipelineArchived(user, companyId, id, archived);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return undefined;
}

export async function saveAutomationAction(companyId: string, id: string | null, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireUser();
  try {
    // The trigger select's value is "<board>|<pipelineId>|<stageKey>".
    const [board, pipelineId, ...rest] = String(fd.get("trigger") ?? "").split("|");
    await saveAutomation(user, companyId, id, {
      name: String(fd.get("name") ?? ""),
      active: fd.get("active") === "on",
      board: board as Board,
      pipelineId: pipelineId || null,
      stageKey: rest.join("|"),
      actions: json(fd, "actions"),
    });
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return { ok: "Saved" };
}

export async function setAutomationActiveAction(companyId: string, id: string, active: boolean) {
  const user = await requireUser();
  try {
    await setAutomationActive(user, companyId, id, active);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return undefined;
}

export async function deleteAutomationAction(companyId: string, id: string) {
  const user = await requireUser();
  try {
    await deleteAutomation(user, companyId, id);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return undefined;
}
