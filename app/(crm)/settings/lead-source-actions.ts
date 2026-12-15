"use server";

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { addUsualSources, saveLeadSource, setLeadSourceActive, setLeadSourceInternal } from "@/lib/services/lead-sources";
import { requireOffice } from "@/lib/session";

async function run(fn: () => Promise<unknown>, ok = "Saved"): Promise<FormResult> {
  try {
    await fn();
  } catch (err) {
    return { error: message(err) };
  }
  for (const p of ["/settings", "/sales", "/leads/new"]) revalidatePath(p);
  return { ok };
}

export async function saveLeadSourceAction(companyId: string, id: string | null, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(() => saveLeadSource(user, companyId, id, String(fd.get("name") ?? "")));
}

export async function setLeadSourceActiveAction(companyId: string, id: string, active: boolean) {
  const user = await requireOffice();
  return run(() => setLeadSourceActive(user, companyId, id, active));
}

export async function setLeadSourceInternalAction(companyId: string, id: string, internal: boolean) {
  const user = await requireOffice();
  return run(() => setLeadSourceInternal(user, companyId, id, internal));
}

export async function addUsualSourcesAction(companyId: string) {
  const user = await requireOffice();
  return run(() => addUsualSources(user, companyId), "Added");
}
