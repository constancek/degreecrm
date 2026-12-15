"use server";

// Bulldog drips: the Drips page (owner), a deal's or job's drip panel (office), contact opt-outs and the company switch.

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import * as S from "@/lib/services/drips";
import { OPT_OUTS, type AutoKind, type OptOutKey } from "@/lib/auto-messages";
import { saveAutoTiming, setAutoOn } from "@/lib/services/auto-settings";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();

async function run(fn: (user: Awaited<ReturnType<typeof requireOffice>>) => Promise<unknown>, ok?: string, paths: string[] = ["/drips"]): Promise<FormResult> {
  const user = await requireOffice();
  try {
    const r = await fn(user);
    for (const p of paths) revalidatePath(p);
    return { ok: typeof r === "string" ? r : ok ?? "Saved." };
  } catch (err) {
    return { error: message(err) };
  }
}

export async function addSequenceAction(companyId: string, board: S.DripBoard, pipelineId: string | null, stageKey: string, _p: FormResult, fd: FormData) {
  return run((u) => S.saveSequence(u, companyId, null, { board, pipelineId, stageKey, name: s(fd, "name") }), "Sequence added.");
}

export async function renameSequenceAction(companyId: string, id: string, _p: FormResult, fd: FormData) {
  return run((u) => S.saveSequence(u, companyId, id, { board: "deal", stageKey: "-", name: s(fd, "name") }), "Renamed.");
}

export async function defaultSequenceAction(companyId: string, id: string) {
  return run((u) => S.setDefaultSequence(u, companyId, id));
}

export async function sequenceActiveAction(companyId: string, id: string, active: boolean) {
  return run((u) => S.setSequenceActive(u, companyId, id, active));
}

export async function deleteSequenceAction(companyId: string, id: string) {
  return run((u) => S.deleteSequence(u, companyId, id));
}

function stepFrom(fd: FormData): S.StepInput {
  return {
    name: s(fd, "name"),
    active: fd.get("active") === "on",
    immediate: s(fd, "when") === "now",
    waitAmount: Number(s(fd, "waitAmount") || 0),
    waitUnit: (s(fd, "waitUnit") || "days") as "days",
    method: s(fd, "method") as "email",
    subject: s(fd, "subject"),
    body: String(fd.get("body") ?? ""),
    smsBody: s(fd, "smsBody"),
  };
}

export async function saveStepAction(companyId: string, sequenceId: string, stepId: string | null, _p: FormResult, fd: FormData) {
  return run((u) => S.saveStep(u, companyId, sequenceId, stepId, stepFrom(fd)), stepId ? "Drip saved." : "Drip added.");
}

export async function stepActiveAction(companyId: string, stepId: string, active: boolean) {
  return run((u) => S.setStepActive(u, companyId, stepId, active));
}

export async function deleteStepAction(companyId: string, stepId: string) {
  return run((u) => S.deleteStep(u, companyId, stepId));
}

export async function testStepAction(companyId: string, stepId: string, _p: FormResult, fd: FormData) {
  return run((u) => S.sendTestDrip(u, companyId, stepId, { email: s(fd, "email"), phone: s(fd, "phone") }));
}

export async function autoOnAction(companyId: string, kind: AutoKind, on: boolean) {
  return run((u) => setAutoOn(u, companyId, kind, on), on ? "On." : "Off.", ["/drips", "/settings"]);
}

export async function dripsOnAction(companyId: string, on: boolean) {
  return run((u) => S.setDripsOn(u, companyId, on), on ? "Drips are on." : "Drips are off.", ["/drips", "/settings"]);
}

const cardPath = (card: { dealId?: string; jobId?: string }) => (card.dealId ? `/sales/${card.dealId}` : `/jobs/${card.jobId}`);

export async function startDripAction(card: { dealId?: string; jobId?: string }, _p: FormResult, fd: FormData) {
  return run((u) => S.startDrip(u, card, s(fd, "sequenceId")), "Drip started.", [cardPath(card)]);
}

export async function stopDripAction(card: { dealId?: string; jobId?: string }) {
  return run((u) => S.stopDrip(u, card), "Drip stopped.", [cardPath(card)]);
}

export async function optOutsAction(customerId: string, _p: FormResult, fd: FormData) {
  const values = Object.fromEntries([...OPT_OUTS.map((o) => o.key), "emailSuppressed"].map((k) => [k, fd.get(k) === "on"])) as Record<OptOutKey | "emailSuppressed", boolean>;
  return run((u) => S.setOptOuts(u, customerId, values), "Opt-outs saved.", [`/customers/${customerId}`]);
}

export async function autoTimingAction(companyId: string, kind: Exclude<AutoKind, "drips">, _p: FormResult, fd: FormData) {
  const num = (k: string) => (fd.has(k) ? Number(String(fd.get(k)).trim()) : undefined);
  const values = Object.fromEntries(
    Object.entries({ hoursBefore: num("hoursBefore"), daysBefore: num("daysBefore"), sendHour: num("sendHour"), daysAfterDue: num("daysAfterDue"), repeatDays: num("repeatDays"), maxReminders: num("maxReminders"), daysAfter: num("daysAfter") }).filter(([, v]) => v !== undefined),
  );
  return run((u) => saveAutoTiming(u, companyId, kind, { ...values, email: fd.get("email") === "on", sms: fd.get("sms") === "on" }), "Saved.", ["/settings"]);
}
