"use server";

// Bulldog Appointments page: new appointment (any event type), change and delete one.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import * as S from "@/lib/services/appointments";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function whenWhere(fd: FormData) {
  return {
    color: s(fd, "color"),
    userId: s(fd, "userId"),
    date: s(fd, "date"),
    start: s(fd, "start"),
    end: s(fd, "end"),
    street: s(fd, "street"),
    unit: s(fd, "unit"),
    city: s(fd, "city"),
    state: s(fd, "state").toUpperCase(),
    zip: s(fd, "zip"),
    details: s(fd, "details"),
  };
}

export async function createAppointmentAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  let done: Awaited<ReturnType<typeof S.createAppointment>>;
  try {
    done = await S.createAppointment(
      user,
      companyId,
      {
        type: s(fd, "type"),
        businessId: s(fd, "customerType") === "business" ? s(fd, "businessId") || "-" : "",
        customerId: s(fd, "customerId"),
        firstName: s(fd, "firstName"),
        lastName: s(fd, "lastName"),
        email: s(fd, "email"),
        phone: s(fd, "phone"),
        source: s(fd, "source"),
        dealName: s(fd, "dealName"),
        ownerId: s(fd, "ownerId"),
        drip: s(fd, "drip"),
        ...whenWhere(fd),
        sendEmail: fd.get("sendEmail") === "on",
        sendSms: fd.get("sendSms") === "on",
        smsBody: s(fd, "smsBody"),
      },
      { force: fd.get("force") === "1" },
    );
  } catch (err) {
    return { error: message(err) };
  }
  if ("conflicts" in done) return { conflicts: done.conflicts };
  revalidatePath("/appointments");
  const saved = done.kind === "deal" ? "On-Site Estimate scheduled and the deal created in Estimate Scheduled." : `${s(fd, "type")} scheduled.`;
  const q = new URLSearchParams({ date: s(fd, "date"), saved: [saved, S.confirmationSummary(done.sent)].filter(Boolean).join(" ") });
  redirect(`/appointments?${q}`);
}

export async function updateAppointmentAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    const r = await S.updateAppointment(user, id, { type: s(fd, "type"), ...whenWhere(fd) }, { force: fd.get("force") === "1" });
    if (r.conflicts) return { conflicts: r.conflicts };
    revalidatePath("/appointments");
    revalidatePath(`/appointments/${id}`);
    const failed = S.notSent(await S.tellCustomer(user, { appointmentId: id }, { email: fd.get("tellEmail") === "on", sms: fd.get("tellSms") === "on", moved: r.moved ?? false }));
    if (failed) return { error: failed };
  } catch (err) {
    return { error: message(err) };
  }
  return { ok: "Saved" };
}

export async function deleteAppointmentAction(id: string): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await S.deleteAppointment(user, id);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/appointments");
  redirect("/appointments?saved=Appointment+deleted.");
}
