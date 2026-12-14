"use server";

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { saveCompanyCalendar, setCompanyCalendarActive } from "@/lib/services/company-calendars";
import { setMyGoogleCalendars } from "@/lib/services/google-calendars";
import { requireUser } from "@/lib/session";

function refresh() {
  revalidatePath("/settings");
  revalidatePath("/schedule");
}

export async function saveCompanyCalendarAction(companyId: string, id: string | null, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireUser();
  try {
    await saveCompanyCalendar(user, companyId, id, { name: String(fd.get("name") ?? ""), color: String(fd.get("color") ?? "") as never });
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return { ok: "Saved" };
}

export async function setCompanyCalendarActiveAction(companyId: string, id: string, active: boolean) {
  const user = await requireUser();
  try {
    await setCompanyCalendarActive(user, companyId, id, active);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  return undefined;
}

export async function setMyGoogleCalendarsAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireUser();
  try {
    await setMyGoogleCalendars(user, fd.getAll("calendar").map(String));
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  revalidatePath("/calendar");
  revalidatePath("/schedule");
  return { ok: "Saved" };
}
