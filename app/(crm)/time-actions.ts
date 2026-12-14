"use server";

// Time clock (Today page, Timesheets page).

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { requireUser } from "@/lib/session";
import * as T from "@/lib/services/time-clock";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function refresh() {
  revalidatePath("/my-day");
  revalidatePath("/timesheets");
}

export async function clockInAction(): Promise<{ error?: string } | undefined> {
  const user = await requireUser();
  try {
    await T.clockIn(user);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
}

export async function clockOutAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireUser();
  try {
    await T.clockOut(user, s(fd, "note"));
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return { ok: "Clocked out." };
}

export async function saveTimeEntryAction(entryId: string | null, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireUser();
  try {
    await T.saveTimeEntry(user, entryId, { userId: s(fd, "userId"), date: s(fd, "date"), startTime: s(fd, "startTime"), endTime: s(fd, "endTime"), note: s(fd, "note") });
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return { ok: "Saved." };
}

export async function deleteTimeEntryAction(entryId: string): Promise<{ error?: string } | undefined> {
  const user = await requireUser();
  try {
    await T.deleteTimeEntry(user, entryId);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
}
