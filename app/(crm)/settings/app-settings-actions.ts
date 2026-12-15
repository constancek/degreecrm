"use server";

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import * as S from "@/lib/services/app-settings";
import { saveProfile } from "@/lib/services/profile";
import { requireOffice, requireUser } from "@/lib/session";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const on = (fd: FormData, k: string) => fd.get(k) === "on";

async function run(fn: () => Promise<unknown>): Promise<FormResult> {
  try {
    await fn();
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/", "layout");
  return { ok: "Saved" };
}

export async function saveEventTypeAction(companyId: string, old: string | null, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(() => S.saveEventType(user, companyId, old, { name: s(fd, "name"), color: s(fd, "color") }));
}

export async function deleteEventTypeAction(companyId: string, name: string) {
  const user = await requireOffice();
  return run(() => S.deleteEventType(user, companyId, name));
}

export async function saveGoogleColorAction(companyId: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(() => S.saveGoogleColor(user, companyId, s(fd, "color")));
}

export async function saveCalendarDisplayAction(companyId: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(() => S.saveCalendarDisplay(user, companyId, { showHolidays: on(fd, "showHolidays"), crewOnBanner: on(fd, "crewOnBanner"), totalOnBanner: on(fd, "totalOnBanner") }));
}

export async function saveAppDefaultsAction(companyId: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(() =>
    S.saveAppDefaults(user, companyId, {
      jobStartTime: s(fd, "jobStartTime"),
      proposalSendTime: s(fd, "proposalSendTime"),
      invoiceSendTime: s(fd, "invoiceSendTime"),
      salespersonId: s(fd, "salespersonId"),
      projectManagerId: s(fd, "projectManagerId"),
      payMethods: fd.getAll("payMethods").map(String),
      contactTypes: s(fd, "contactTypes"),
      estimateConfirm: on(fd, "estimateConfirm"),
    }),
  );
}

export async function saveProfileAction(_prev: FormResult, fd: FormData) {
  const user = await requireUser();
  return run(() =>
    saveProfile(user, {
      name: s(fd, "name"),
      phone: s(fd, "phone"),
      address: s(fd, "address"),
      emailSignature: s(fd, "emailSignature"),
      calendarView: s(fd, "calendarView") as "month",
      googleAppointments: on(fd, "googleAppointments"),
      googleJobs: on(fd, "googleJobs"),
    }),
  );
}
