"use server";

// Send by email / text (proposals, change orders, invoices, crew work orders), message templates, email and test-mode
// settings, and notification switches.

import { revalidatePath } from "next/cache";
import { easternLocalToDate } from "@/lib/eastern";
import { MESSAGE_KINDS, type MessageKind } from "@/lib/message-templates";
import { parseDollars } from "@/lib/money";
import { NOTIFY_EVENT_KEYS } from "@/lib/notify-events";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { ValidationError } from "@/lib/services/actor";
import * as M from "@/lib/services/messaging";
import { cancelMessage, markRequestPaid, sendMessage } from "@/lib/services/outbound";
import { saveNotifyPrefs, setCompanyNotify } from "@/lib/services/notify";


export async function sendMessageAction(kind: MessageKind, id: string, path: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    if (!MESSAGE_KINDS.includes(kind)) throw new ValidationError("Unknown record");
    const later = fd.get("when") === "later";
    const sendAt = later ? easternLocalToDate(String(fd.get("sendAt") ?? "")) : null;
    if (later && !sendAt) throw new ValidationError("Pick the day and time to send it");
    const r = await sendMessage(user, kind, id, {
      channel: fd.get("channel") === "sms" ? "sms" : "email",
      to: String(fd.get("to") ?? ""),
      cc: String(fd.get("cc") ?? ""),
      subject: String(fd.get("subject") ?? ""),
      body: String(fd.get("body") ?? ""),
      attachPdf: fd.get("attachPdf") === "on",
      sendAt,
      amountCents: kind === "payment_request" ? parseDollars(String(fd.get("amount") ?? "")) : null,
    });
    revalidatePath(path);
    return { ok: r.scheduled ? "Scheduled" : "Sent" };
  } catch (err) {
    revalidatePath(path);
    return { error: message(err) };
  }
}

export async function markRequestPaidAction(messageId: string, path: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await markRequestPaid(user, messageId, { paidOn: String(fd.get("paidOn") ?? ""), method: String(fd.get("method") ?? ""), reference: String(fd.get("reference") ?? "") });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(path);
  return { ok: "Saved" };
}

export async function cancelMessageAction(messageId: string, path: string) {
  const user = await requireOffice();
  try {
    await cancelMessage(user, messageId);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(path);
}

export async function emailSettingsAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await M.saveEmailSettings(user, companyId, {
      testEmails: String(fd.get("testEmails") ?? ""),
      testPhones: String(fd.get("testPhones") ?? ""),
      emailFrom: String(fd.get("emailFrom") ?? ""),
      replyEmail: String(fd.get("replyEmail") ?? ""),
      bccOnReceipt: String(fd.get("bccOnReceipt") ?? ""),
    });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  return { ok: "Saved" };
}

export async function sendModeAction(companyId: string, mode: "test" | "live") {
  const user = await requireOffice();
  try {
    await M.setSendMode(user, companyId, mode);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
}

export async function templateAction(companyId: string, key: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await M.saveTemplate(user, companyId, key, { subject: String(fd.get("subject") ?? ""), body: String(fd.get("body") ?? "") });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  return { ok: "Saved" };
}

export async function restoreTemplateAction(companyId: string, key: string) {
  const user = await requireOffice();
  try {
    await M.restoreTemplate(user, companyId, key);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
}

export async function notifyPrefsAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await saveNotifyPrefs(
      user,
      NOTIFY_EVENT_KEYS.map((event) => ({ event, inApp: fd.get(`inApp.${event}`) === "on", email: fd.get(`email.${event}`) === "on", text: fd.get(`text.${event}`) === "on" })),
    );
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  return { ok: "Saved" };
}

export async function companyNotifyAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await setCompanyNotify(user, companyId, NOTIFY_EVENT_KEYS.filter((e) => fd.get(`on.${e}`) === "on"));
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  return { ok: "Saved" };
}
