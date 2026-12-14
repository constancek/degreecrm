"use server";

// Non-job calendar events (meetings, training, time off) on Degree's calendar.

import { revalidatePath } from "next/cache";
import { message } from "@/lib/server/form";
import { requireUser } from "@/lib/session";
import * as E from "@/lib/services/calendar-events";

export type EventResult = { error?: string; ok?: string; date?: string } | undefined;

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

export async function saveCalendarEventAction(eventId: string | null, _prev: EventResult, fd: FormData): Promise<EventResult> {
  const user = await requireUser();
  try {
    await E.saveCalendarEvent(user, eventId, {
      title: s(fd, "title"),
      date: s(fd, "date"),
      startTime: s(fd, "startTime"),
      endTime: s(fd, "endTime"),
      userIds: fd.getAll("userIds").map(String),
      location: s(fd, "location"),
      notes: s(fd, "notes"),
    });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/calendar");
  return { ok: "Saved.", date: s(fd, "date") };
}

export async function deleteCalendarEventAction(eventId: string): Promise<EventResult> {
  const user = await requireUser();
  try {
    await E.deleteCalendarEvent(user, eventId);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/calendar");
  return { ok: "Deleted." };
}
