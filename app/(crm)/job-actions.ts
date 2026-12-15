"use server";

// Remodel jobs and purchase orders.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dollars, message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { createPurchaseOrder, deletePurchaseOrder, savePurchaseOrder, type PoInput } from "@/lib/services/purchase-orders";
import { createRemodelJob, deleteRemodelJob, setJobColumn, setRemodelStatus, setWorkDates, updateRemodelJob, type RemodelJobInput } from "@/lib/services/remodel-jobs";
import { setJobRepeat, stopJobRepeat } from "@/lib/services/recurring-jobs";
import { setJobTeam } from "@/lib/services/crews";
import type { RemodelStatus } from "@/lib/job-labels";
import type { PoStatus } from "@/generated/prisma/enums";

function jobInput(fd: FormData): RemodelJobInput {
  const s = (k: string) => String(fd.get(k) ?? "");
  return {
    title: s("title"),
    customerName: s("customerName"),
    customerPhone: s("customerPhone"),
    customerEmail: s("customerEmail"),
    street: s("street"),
    city: s("city"),
    state: s("state"),
    zip: s("zip"),
    status: s("status") as RemodelJobInput["status"],
    contractCents: dollars(fd, "contract", "Contract price"),
    materialsBudgetCents: dollars(fd, "materialsBudget", "Materials budget"),
    startDate: s("startDate"),
    endDate: s("endDate"),
    notes: s("notes"),
  };
}

export async function createJobAction(companyId: string, customerId: string | undefined, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  let id: string;
  try {
    id = (await createRemodelJob(user, companyId, jobInput(fd), { customerId, templateId: String(fd.get("templateId") ?? "") || undefined })).id;
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/jobs");
  redirect(`/jobs/${id}`);
}

export async function updateJobAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await updateRemodelJob(user, id, jobInput(fd));
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/jobs");
  revalidatePath(`/jobs/${id}`);
  return { ok: "Saved" };
}

export async function deleteJobAction(id: string): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await deleteRemodelJob(user, id);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/jobs");
  revalidatePath("/purchase-orders");
  redirect("/jobs");
}

export async function createPoAction(jobId: string): Promise<FormResult> {
  const user = await requireOffice();
  let id: string;
  try {
    id = (await createPurchaseOrder(user, jobId)).id;
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/purchase-orders");
  revalidatePath(`/jobs/${jobId}`);
  redirect(`/purchase-orders/${id}`);
}

export type SavePoResult = { error: string } | { savedAt: string; status: PoStatus; receivedOn: string; paidOn: string };

export async function savePoAction(id: string, input: PoInput, openedAt: string): Promise<SavePoResult> {
  const user = await requireOffice();
  try {
    const po = await savePurchaseOrder(user, id, input, new Date(openedAt));
    revalidatePath("/purchase-orders");
    revalidatePath("/jobs");
    revalidatePath(`/jobs/${po.jobId}`);
    return { savedAt: po.updatedAt.toISOString(), status: po.status, receivedOn: po.receivedOn ?? "", paidOn: po.paidOn ?? "" };
  } catch (err) {
    return { error: message(err) };
  }
}

export async function deletePoAction(id: string): Promise<FormResult> {
  const user = await requireOffice();
  let jobId: string;
  try {
    ({ jobId } = await deletePurchaseOrder(user, id));
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/purchase-orders");
  revalidatePath(`/jobs/${jobId}`);
  redirect(`/jobs/${jobId}`);
}

export async function setJobStatusAction(jobId: string, status: RemodelStatus): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await setRemodelStatus(user, jobId, status);
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  return { ok: "Updated" };
}

export async function setJobColumnAction(jobId: string, column: string): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await setJobColumn(user, jobId, column);
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  return { ok: "Moved" };
}

/** Type "One time" stops the repeat; "Recurring" starts or changes it. */
export async function setJobRepeatAction(jobId: string, repeats: boolean, _p: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const s = (k: string) => String(fd.get(k) ?? "");
  try {
    if (s("type") === "recurring") {
      await setJobRepeat(user, jobId, { frequency: s("frequency") as never, firstOn: s("firstOn"), endsOn: s("endsOn"), priceCents: dollars(fd, "price", "Price"), leadDays: Number(s("leadDays")) });
    } else if (repeats) await stopJobRepeat(user, jobId);
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  return { ok: "Saved." };
}

export async function setWorkDatesAction(jobId: string, _p: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await setWorkDates(user, jobId, { started: String(fd.get("started") ?? ""), completed: String(fd.get("completed") ?? "") });
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  return { ok: "Saved." };
}

export async function setJobTeamAction(jobId: string, _p: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await setJobTeam(user, jobId, { projectManagerId: String(fd.get("projectManagerId") ?? ""), crewId: String(fd.get("crewId") ?? "") });
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath(`/jobs/${jobId}`);
  revalidatePath("/jobs");
  revalidatePath("/jobs/board");
  return { ok: "Saved." };
}
