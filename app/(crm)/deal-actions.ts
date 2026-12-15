"use server";

// Bulldog sales pipeline (deals).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dollars, message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { notSent, tellCustomer } from "@/lib/services/appointments";
import { appointmentConflicts, addDealNote, createDeal, createDealEstimate, deleteDeal, getDeal, moveDeal, moveDealToCustomStage, moveDealToPipeline, scheduleDeal, updateDeal, winDeal, type DealInput } from "@/lib/services/deals";
import type { DealStage } from "@/generated/prisma/enums";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");

function refresh(id?: string) {
  revalidatePath("/sales");
  if (id) revalidatePath(`/sales/${id}`);
}

export async function createDealAction(companyId: string, customerId: string | undefined, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  let id: string;
  try {
    id = (
      await createDeal(
        user,
        companyId,
        {
          title: s(fd, "title"),
          customerName: s(fd, "customerName"),
          customerPhone: s(fd, "customerPhone"),
          customerEmail: s(fd, "customerEmail"),
          street: s(fd, "street"),
          city: s(fd, "city"),
          state: s(fd, "state"),
          zip: s(fd, "zip"),
          source: s(fd, "source"),
          stage: (s(fd, "stage") || "cold") as DealInput["stage"],
          valueCents: dollars(fd, "value", "Value"),
          notes: s(fd, "notes"),
        },
        // A deal made from one of the owner's pipelines: its stage comes from that pipeline.
        { customerId, pipelineId: s(fd, "pipelineId") || null, pipelineStageId: s(fd, "pipelineStageId") || null },
      )
    ).id;
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  redirect(`/sales/${id}`);
}

export async function updateDealAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await updateDeal(user, id, { title: s(fd, "title"), source: s(fd, "source"), valueCents: dollars(fd, "value", "Value"), notes: s(fd, "notes"), ...(fd.has("ownerId") ? { ownerId: s(fd, "ownerId") } : {}) });
  } catch (err) {
    return { error: message(err) };
  }
  refresh(id);
  return { ok: "Saved" };
}

export async function moveDealAction(id: string, target: string): Promise<{ error?: string; jobId?: string } | undefined> {
  const user = await requireOffice();
  try {
    // `c:<id>` = one of the owner's own columns; anything else is a built-in stage.
    const jobId = target.startsWith("c:") ? (await moveDealToCustomStage(user, id, target.slice(2)), null) : await moveDeal(user, id, target as DealStage);
    refresh(id);
    revalidatePath("/jobs/board");
    return jobId ? { jobId } : undefined;
  } catch (err) {
    return { error: message(err) };
  }
}

export async function moveDealToPipelineAction(id: string, pipelineId: string | null): Promise<{ error?: string } | undefined> {
  const user = await requireOffice();
  try {
    await moveDealToPipeline(user, id, pipelineId);
    refresh(id);
  } catch (err) {
    return { error: message(err) };
  }
}

export async function scheduleDealAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    const minutes = Number(s(fd, "minutes")) || 60;
    const raw = { date: s(fd, "date"), time: s(fd, "time"), minutes, type: s(fd, "type"), with: s(fd, "with"), userId: s(fd, "userId") || null, calendarId: s(fd, "calendarId") || null, ...(fd.has("color") ? { color: s(fd, "color") } : {}), ...(fd.has("details") ? { details: s(fd, "details") } : {}) };
    if (fd.get("force") !== "1") {
      const conflicts = await appointmentConflicts(id, raw);
      if (conflicts.length) return { conflicts };
    }
    const before = await getDeal(user, id);
    await scheduleDeal(user, id, raw);
    refresh(id);
    const after = await getDeal(user, id);
    const moved = Boolean(before.appointmentAt) && before.appointmentAt?.getTime() !== after.appointmentAt?.getTime();
    const failed = notSent(await tellCustomer(user, { dealId: id }, { email: fd.get("tellEmail") === "on", sms: fd.get("tellSms") === "on", moved }));
    if (failed) return { error: failed };
  } catch (err) {
    return { error: message(err) };
  }
  refresh(id);
  return { ok: "Saved" };
}

export async function dealEstimateAction(id: string): Promise<{ error?: string } | undefined> {
  const user = await requireOffice();
  let jobId: string;
  try {
    jobId = (await createDealEstimate(user, id)).id;
  } catch (err) {
    return { error: message(err) };
  }
  refresh(id);
  redirect(`/jobs/${jobId}`);
}

export async function winDealAction(id: string): Promise<{ error?: string } | undefined> {
  const user = await requireOffice();
  let jobId: string;
  try {
    jobId = await winDeal(user, id);
  } catch (err) {
    return { error: message(err) };
  }
  refresh(id);
  revalidatePath("/jobs/board");
  redirect(`/jobs/${jobId}`);
}

export async function dealNoteAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await addDealNote(user, id, s(fd, "note"));
  } catch (err) {
    return { error: message(err) };
  }
  refresh(id);
  return { ok: "Saved" };
}

export async function deleteDealAction(id: string): Promise<{ error?: string } | undefined> {
  const user = await requireOffice();
  try {
    await deleteDeal(user, id);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  redirect("/sales");
}
