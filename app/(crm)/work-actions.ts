"use server";

// Work logs, job costs, checklists and crew payments.

import { revalidatePath } from "next/cache";
import { dollars, message, type FormResult } from "@/lib/server/form";
import { ValidationError } from "@/lib/services/actor";
import { addExpense, addTask, applyChecklist, deleteChecklistTemplate, deleteCrewPayment, deleteExpense, deleteTask, deleteWork, logWork, recordCrewPayment, saveChecklistTemplate, setTaskDone, type ExpenseInput, type PaymentInput, type WorkInput } from "@/lib/services/work";
import { requireOffice, type StaffActor } from "@/lib/session";
import { refreshJobCosts } from "@/lib/services/books-sync";

/** Runs a change, refreshes the pages that show it, and turns our own errors into messages. */
async function run(fn: (user: StaffActor) => Promise<unknown>, jobId?: string): Promise<{ error?: string; ok?: string }> {
  const user = await requireOffice();
  try {
    await fn(user);
  } catch (e) {
    return { error: message(e) };
  }
  if (jobId) revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/pay");
  return { ok: "Saved" };
}
const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");

export async function logWorkAction(jobId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run(async (u) => {
    const payType = s(fd, "payType") as WorkInput["payType"];
    const qty = payType === "job" ? 1 : Number(s(fd, "qty").trim() || "0");
    if (!Number.isFinite(qty)) throw new ValidationError("Days or hours should be a number, like 1.5");
    await logWork(u, jobId, { workerId: s(fd, "workerId"), date: s(fd, "date"), payType, qty, rateCents: dollars(fd, "rate", "The rate"), note: s(fd, "note") });
  }, jobId);
}
export async function deleteWorkAction(jobId: string, id: string) {
  return run((u) => deleteWork(u, id), jobId);
}
export async function addExpenseAction(jobId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) => addExpense(u, jobId, { date: s(fd, "date"), category: s(fd, "category") as ExpenseInput["category"], vendor: s(fd, "vendor"), note: s(fd, "note"), amountCents: dollars(fd, "amount", "The amount") }), jobId);
}
export async function refreshJobCostsAction(jobId: string) {
  const user = await requireOffice();
  try {
    const n = await refreshJobCosts(user, jobId);
    revalidatePath(`/jobs/${jobId}`);
    return { ok: n === 1 ? "Kathy has 1 cost on this job." : `Kathy has ${n} costs on this job.` };
  } catch (e) {
    return { error: message(e) };
  }
}
export async function deleteExpenseAction(jobId: string, id: string) {
  return run((u) => deleteExpense(u, id), jobId);
}
export async function addTaskAction(jobId: string, title: string, dueOn: string) {
  return run((u) => addTask(u, jobId, { title, dueOn }), jobId);
}
export async function setTaskDoneAction(jobId: string, id: string, done: boolean) {
  return run((u) => setTaskDone(u, id, done), jobId);
}
export async function deleteTaskAction(jobId: string, id: string) {
  return run((u) => deleteTask(u, id), jobId);
}
export async function applyChecklistAction(jobId: string, templateId: string) {
  return run((u) => applyChecklist(u, jobId, templateId), jobId);
}
export async function saveChecklistAction(companyId: string, id: string | undefined, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const r = await run((u) =>
    saveChecklistTemplate(u, companyId, {
      id,
      name: s(fd, "name"),
      text: s(fd, "items"),
      jobTitle: s(fd, "jobTitle"),
      jobNotes: s(fd, "jobNotes"),
      materialsBudgetCents: dollars(fd, "materialsBudget", "Materials budget"),
      labelIds: fd.getAll("labelIds").map(String),
    }),
  );
  revalidatePath("/jobs/new");
  revalidatePath("/jobs/checklists");
  return r;
}
export async function deleteChecklistAction(companyId: string, id: string) {
  const r = await run((u) => deleteChecklistTemplate(u, companyId, id));
  revalidatePath("/jobs/checklists");
  return r;
}
export async function recordPaymentAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) =>
    recordCrewPayment(u, companyId, {
      workerId: s(fd, "workerId"),
      entryIds: fd.getAll("entryIds").map(String),
      amountCents: dollars(fd, "amount", "The amount"),
      paidOn: s(fd, "paidOn"),
      method: s(fd, "method") as PaymentInput["method"],
      reference: s(fd, "reference"),
      note: s(fd, "note"),
    }),
  );
}
export async function deletePaymentAction(id: string) {
  return run((u) => deleteCrewPayment(u, id));
}
