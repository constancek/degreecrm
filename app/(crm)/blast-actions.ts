"use server";

// Bulldog blasts (owner): start, edit, test, send / schedule, cancel, duplicate, delete.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { easternLocalToDate } from "@/lib/eastern";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { ValidationError } from "@/lib/services/actor";
import * as S from "@/lib/services/blasts";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

function blastFrom(fd: FormData): S.BlastInput {
  return {
    name: s(fd, "name"),
    method: (s(fd, "method") || "email") as "email",
    subject: s(fd, "subject"),
    body: String(fd.get("body") ?? ""),
    smsBody: s(fd, "smsBody"),
    audience: { kind: s(fd, "kind"), source: s(fd, "source"), ownerId: s(fd, "ownerId"), tag: s(fd, "tag"), withBusiness: fd.get("withBusiness") === "on" },
  };
}

async function run(fn: (user: Awaited<ReturnType<typeof requireOffice>>) => Promise<unknown>, ok: string, paths: string[]): Promise<FormResult> {
  const user = await requireOffice();
  try {
    const r = await fn(user);
    for (const p of paths) revalidatePath(p);
    return { ok: typeof r === "string" ? r : ok };
  } catch (err) {
    return { error: message(err) };
  }
}

export async function startBlastAction(companyId: string, _p: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  let id: string;
  try {
    id = (await S.saveBlast(user, companyId, null, blastFrom(fd))).id;
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/blasts");
  redirect(`/blasts/${id}`);
}

export async function saveBlastAction(companyId: string, id: string, _p: FormResult, fd: FormData) {
  return run((u) => S.saveBlast(u, companyId, id, blastFrom(fd)), "Blast saved.", ["/blasts", `/blasts/${id}`]);
}

export async function testBlastAction(companyId: string, id: string, _p: FormResult, fd: FormData) {
  return run((u) => S.sendTestBlast(u, companyId, id, { email: s(fd, "email") || undefined, phone: s(fd, "phone") || undefined }), "Test sent.", []);
}

export async function sendBlastNowAction(companyId: string, id: string) {
  return run((u) => S.sendBlast(u, companyId, id, null), "Sending.", ["/blasts", `/blasts/${id}`]);
}

export async function scheduleBlastAction(companyId: string, id: string, _p: FormResult, fd: FormData) {
  return run(
    async (u) => {
      const at = easternLocalToDate(s(fd, "sendAt"));
      if (!at) throw new ValidationError("Pick the day and time to send it");
      if (at.getTime() <= Date.now()) throw new ValidationError("Pick a time in the future");
      await S.sendBlast(u, companyId, id, at);
    },
    "Scheduled.",
    ["/blasts", `/blasts/${id}`],
  );
}

export async function cancelBlastAction(companyId: string, id: string) {
  return run((u) => S.cancelBlast(u, companyId, id), "Cancelled.", ["/blasts", `/blasts/${id}`]);
}

export async function duplicateBlastAction(companyId: string, id: string) {
  const user = await requireOffice();
  let copy: string;
  try {
    copy = (await S.duplicateBlast(user, companyId, id)).id;
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/blasts");
  redirect(`/blasts/${copy}`);
}

export async function deleteBlastAction(companyId: string, id: string) {
  const user = await requireOffice();
  try {
    await S.deleteBlast(user, companyId, id);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/blasts");
  redirect("/blasts");
}
