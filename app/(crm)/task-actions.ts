"use server";

// Office tasks (to-dos) on the Tasks page, deals and jobs.

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import * as T from "@/lib/services/tasks";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function refresh(t: { dealId: string | null; jobId: string | null }) {
  revalidatePath("/tasks");
  revalidatePath("/home");
  if (t.dealId) revalidatePath(`/sales/${t.dealId}`);
  if (t.jobId) revalidatePath(`/jobs/${t.jobId}`);
}

/** `about` fixes the record (from a deal's or job's page); otherwise the form's "record" field ("deal:<id>" / "job:<id>"). */
export async function saveTaskAction(companyId: string, taskId: string | null, about: { dealId?: string; jobId?: string } | null, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const [kind, id] = s(fd, "record").split(":");
  try {
    const t = await T.saveTask(user, companyId, taskId, {
      title: s(fd, "title"),
      notes: s(fd, "notes"),
      dueOn: s(fd, "dueOn"),
      assignedToId: s(fd, "assignedToId") || null,
      dealId: about?.dealId ?? (kind === "deal" && id ? id : null),
      jobId: about?.jobId ?? (kind === "job" && id ? id : null),
    });
    refresh(t);
  } catch (err) {
    return { error: message(err) };
  }
  return { ok: "Saved" };
}

export async function taskDoneAction(taskId: string, done: boolean) {
  const user = await requireOffice();
  try {
    refresh(await T.setTaskDone(user, taskId, done));
  } catch (err) {
    return { error: message(err) };
  }
}

export async function deleteTaskAction(taskId: string) {
  const user = await requireOffice();
  try {
    refresh(await T.deleteTask(user, taskId));
  } catch (err) {
    return { error: message(err) };
  }
}
