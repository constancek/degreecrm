"use server";

// Bulldog Job Schedule: add, change and remove days on a job's schedule.

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import * as S from "@/lib/services/job-schedule";
import type { JobEventType } from "@/generated/prisma/client";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function input(fd: FormData): S.JobEventInput {
  const startDate = s(fd, "startDate");
  return {
    type: (s(fd, "type") || "work") as JobEventType,
    title: s(fd, "title"),
    startDate,
    endDate: s(fd, "endDate") || startDate,
    startTime: s(fd, "startTime"),
    endTime: s(fd, "endTime"),
    crewIds: fd.getAll("crewIds").map(String).filter(Boolean),
    userId: s(fd, "userId") || null,
    notes: s(fd, "notes"),
  };
}

async function run(jobId: string, fn: () => Promise<unknown>, ok = "Saved"): Promise<FormResult> {
  try {
    await fn();
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/schedule");
  revalidatePath(`/jobs/${jobId}`);
  return { ok };
}

/** From a job page: jobId is fixed. From the calendar: the job comes from the form. */
export async function saveJobEventAction(jobId: string | null, eventId: string | null, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  const id = jobId ?? s(fd, "jobId");
  if (!id) return { error: "Pick a job" };
  return run(id, () => S.saveJobEvent(user, id, eventId, input(fd)), "On the schedule");
}

export async function deleteJobEventAction(jobId: string, eventId: string) {
  const user = await requireOffice();
  return run(jobId, () => S.deleteJobEvent(user, eventId), "Removed");
}
