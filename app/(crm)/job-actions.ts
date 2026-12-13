"use server";

// Remodel jobs and purchase orders.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { parseDollars } from "@/lib/money";
import { requireOffice } from "@/lib/session";
import { ForbiddenError, NotFoundError, ValidationError } from "@/lib/services/actor";
import { createPurchaseOrder, deletePurchaseOrder, savePurchaseOrder, type PoInput } from "@/lib/services/purchase-orders";
import { createRemodelJob, deleteRemodelJob, updateRemodelJob, type RemodelJobInput } from "@/lib/services/remodel-jobs";
import type { PoStatus } from "@/generated/prisma/enums";

export type FormResult = { error?: string; ok?: string } | undefined;

function message(err: unknown): string {
  if (err instanceof z.ZodError) return err.issues[0]?.message ?? "Please check the form";
  if (err instanceof ValidationError || err instanceof ForbiddenError || err instanceof NotFoundError) return err.message;
  console.error(err);
  return "Something went wrong. Please try again.";
}

function dollars(fd: FormData, key: string, label: string): number {
  const raw = String(fd.get(key) ?? "").trim();
  if (!raw) return 0;
  const cents = parseDollars(raw);
  if (cents == null) throw new ValidationError(`${label} isn't a dollar amount`);
  return cents;
}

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

export async function createJobAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  let id: string;
  try {
    id = (await createRemodelJob(user, companyId, jobInput(fd))).id;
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
