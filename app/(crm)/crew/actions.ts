"use server";

import { revalidatePath } from "next/cache";
import { requireOffice } from "@/lib/session";
import { dollars, message, type FormResult } from "@/lib/server/form";
import { addWorker, approveWorker, askForChanges, deleteWorkerFile, revealBank, revealTin, saveCrewSettings, sendNewLink, setWorkerActive, updateWorker, type LinkResult, type WorkerInput } from "@/lib/services/crew";

function workerInput(fd: FormData): WorkerInput {
  const s = (k: string) => String(fd.get(k) ?? "");
  return {
    kind: s("kind") as WorkerInput["kind"],
    firstName: s("firstName"),
    lastName: s("lastName"),
    phone: s("phone"),
    email: s("email"),
    trade: s("trade"),
    payType: s("payType") as WorkerInput["payType"],
    payRateCents: dollars(fd, "payRate", "The rate"),
    companyIds: fd.getAll("companyIds").map(String),
    notes: s("notes"),
    ...(s("kind") === "employee" ? { street: s("street"), city: s("city"), state: s("state"), zip: s("zip") } : {}),
  };
}

export type InviteResult = { error?: string; workerId?: string; link?: string; sent?: boolean; reason?: string };

export async function addWorkerAction(_prev: InviteResult | undefined, fd: FormData): Promise<InviteResult> {
  const user = await requireOffice();
  try {
    const r = await addWorker(user, workerInput(fd), { sendText: fd.get("sendText") === "on" });
    revalidatePath("/crew");
    return { workerId: r.worker.id, link: r.link, sent: r.sent, reason: r.reason };
  } catch (e) {
    return { error: message(e) };
  }
}

/** Runs a change to one crew member and refreshes their page. */
async function change<T>(id: string, fn: (user: Awaited<ReturnType<typeof requireOffice>>) => Promise<T>): Promise<{ error: string } | { error?: undefined; value: T }> {
  const user = await requireOffice();
  try {
    const value = await fn(user);
    revalidatePath("/crew");
    revalidatePath(`/crew/${id}`);
    return { value };
  } catch (e) {
    return { error: message(e) };
  }
}

export async function updateWorkerAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const r = await change(id, (u) => updateWorker(u, id, workerInput(fd)));
  return r.error !== undefined ? { error: r.error } : { ok: "Saved" };
}
export async function approveAction(id: string) {
  return change(id, (u) => approveWorker(u, id));
}
export async function askForChangesAction(id: string, note: string, sendText: boolean) {
  return change<LinkResult | null>(id, (u) => askForChanges(u, id, note, { sendText }));
}
export async function newLinkAction(id: string, sendText: boolean) {
  return change<LinkResult>(id, (u) => sendNewLink(u, id, { sendText }));
}
export async function setActiveAction(id: string, active: boolean) {
  return change(id, (u) => setWorkerActive(u, id, active));
}
export async function deleteFileAction(workerId: string, docId: string) {
  return change(workerId, (u) => deleteWorkerFile(u, docId));
}
export async function revealTinAction(id: string) {
  return change(id, async (u) => (await revealTin(u, id)).tin);
}
export async function revealBankAction(id: string) {
  return change(id, (u) => revealBank(u, id));
}

export async function saveCrewSettingsAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const s = (k: string) => String(fd.get(k) ?? "");
  try {
    const { newVersion } = await saveCrewSettings(user, companyId, { legalName: s("legalName"), phone: s("phone"), textFrom: s("textFrom"), agreementText: s("agreementText") });
    revalidatePath("/settings");
    return { ok: newVersion ? "Saved as a new version. New crew sign this one." : "Saved" };
  } catch (e) {
    return { error: message(e) };
  }
}
