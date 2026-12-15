"use server";

// Settings -> Booking forms (owner) and "Send booking link" (office).

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { QUESTION_TYPES, type QuestionType } from "@/lib/booking-form";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { ValidationError } from "@/lib/services/actor";
import * as B from "@/lib/services/booking-forms";
import { sendMessage } from "@/lib/services/outbound";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const page = (id: string) => `/settings/booking/${id}`;

export async function createBookingFormAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  let id: string;
  try {
    id = (await B.createBookingForm(user, companyId, s(fd, "name"))).id;
  } catch (err) {
    return { error: message(err) };
  }
  redirect(page(id));
}

export async function duplicateBookingFormAction(formId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await B.duplicateBookingForm(user, formId, s(fd, "name"));
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  return { ok: "Copied" };
}

export async function deleteBookingFormAction(formId: string) {
  const user = await requireOffice();
  try {
    await B.deleteBookingForm(user, formId);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
}

export async function saveBookingFormAction(formId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const on = (k: string) => fd.get(k) === "on";
  try {
    await B.saveBookingForm(user, formId, {
      name: s(fd, "name"),
      slug: s(fd, "slug"),
      title: s(fd, "title"),
      description: s(fd, "description"),
      hideDetails: on("hideDetails"),
      hideDates: on("hideDates"),
      allowPhotos: on("allowPhotos"),
      requirePhotos: on("requirePhotos"),
      photosLabel: s(fd, "photosLabel"),
      showSocials: on("showSocials"),
      showCompany: on("showCompany"),
      leadSource: s(fd, "leadSource"),
      thankYouUrl: s(fd, "thankYouUrl"),
      dripSequenceId: s(fd, "dripSequenceId") || null,
      days: fd.getAll("days").map(Number),
    });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(page(formId));
  return { ok: "Saved" };
}

export async function saveQuestionAction(formId: string, questionId: string | null, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    const type = s(fd, "type");
    if (!(type in QUESTION_TYPES)) throw new ValidationError("Pick an answer type");
    const choices = s(fd, "choices").split("\n").map((c) => c.trim()).filter(Boolean);
    await B.saveQuestion(user, formId, questionId, { prompt: s(fd, "prompt"), type: type as QuestionType, required: fd.get("required") === "on", choices });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(page(formId));
  return { ok: "Saved" };
}

export async function deleteQuestionAction(formId: string, questionId: string) {
  const user = await requireOffice();
  try {
    await B.deleteQuestion(user, formId, questionId);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(page(formId));
}

/** Sends a form's link by email, text or both. */
export async function sendBookingLinkAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const via = s(fd, "via");
  const formId = s(fd, "formId");
  let emailed = false;
  try {
    if (!["email", "sms", "both"].includes(via)) throw new ValidationError("Pick email, text or both");
    if (via !== "sms") {
      await sendMessage(user, "booking_link", formId, { channel: "email", to: s(fd, "email"), subject: s(fd, "subject"), body: s(fd, "emailBody") });
      emailed = true;
    }
    if (via !== "email") await sendMessage(user, "booking_link", formId, { channel: "sms", to: s(fd, "phone"), body: s(fd, "smsBody") });
  } catch (err) {
    return { error: emailed ? `The email went out, but the text didn't: ${message(err)} Pick Text to try only that again.` : message(err) };
  }
  return { ok: "Sent" };
}

export async function sendFormCodeAction(formId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await B.sendFormCode(user, formId, { to: s(fd, "to"), note: s(fd, "note") });
  } catch (err) {
    return { error: message(err) };
  }
  return { ok: "Sent" };
}
