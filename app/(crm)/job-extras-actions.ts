"use server";

// Bulldog job labels, job files and the label list in Settings.

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { composeMessage } from "@/lib/services/outbound";
import * as X from "@/lib/services/job-extras";
import { ValidationError } from "@/lib/services/actor";
import type { LabelColor } from "@/lib/job-label-colors";

async function run(paths: string[], fn: () => Promise<unknown>, ok = "Saved"): Promise<FormResult> {
  try {
    await fn();
  } catch (err) {
    return { error: message(err) };
  }
  for (const p of paths) revalidatePath(p);
  return { ok };
}

const jobPaths = (jobId: string) => [`/jobs/${jobId}`, "/jobs", "/jobs/board"];

export async function setJobLabelAction(jobId: string, labelId: string, on: boolean) {
  const user = await requireOffice();
  return run(jobPaths(jobId), () => X.setJobLabel(user, jobId, labelId, on));
}

export async function jobNoteAction(jobId: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(jobPaths(jobId), () => X.addJobNote(user, jobId, String(fd.get("note") ?? "")));
}

/** "Send work order" on a card: the crew link is made first if there isn't one, then the message is filled in. */
export async function composeWorkOrderAction(jobId: string, channel: "email" | "sms") {
  const user = await requireOffice();
  try {
    await X.startCrewLink(user, jobId);
    return { composed: await composeMessage(user, "work_order", jobId, channel) };
  } catch (err) {
    return { error: message(err) };
  }
}

export async function composeInvoiceAction(invoiceId: string, channel: "email" | "sms") {
  const user = await requireOffice();
  try {
    return { composed: await composeMessage(user, "invoice", invoiceId, channel) };
  } catch (err) {
    return { error: message(err) };
  }
}

export async function jobFileAction(jobId: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(jobPaths(jobId), async () => {
    const files = fd.getAll("file").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) throw new ValidationError("Pick a file");
    for (const f of files) await X.addJobFile(user, jobId, { name: f.name, type: f.type, bytes: Buffer.from(await f.arrayBuffer()) });
  }, "Added");
}

/** After the browser sent a file straight to the store: check it and list it on the job. */
export async function finishJobUploadAction(jobId: string, pathname: string, name: string): Promise<FormResult> {
  const user = await requireOffice();
  return run(jobPaths(jobId), () => X.finishDirectJobUpload(user, jobId, { pathname, name }), "Added");
}

/** A fresh store path for one file (the browser can't make the random part itself in a way we trust). */
export async function newJobFilePathAction(jobId: string, name: string): Promise<{ path?: string; error?: string }> {
  const user = await requireOffice();
  try {
    await X.startDirectJobUpload(user, jobId, `jobs/${jobId}/x`);
    return { path: X.newJobFilePath(jobId, name) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Couldn't start the upload" };
  }
}

export async function jobFileWorkOrderAction(jobId: string, fileId: string, on: boolean) {
  const user = await requireOffice();
  return run(jobPaths(jobId), () => X.setJobFileOnWorkOrder(user, jobId, fileId, on));
}

export async function deleteJobFileAction(jobId: string, fileId: string) {
  const user = await requireOffice();
  return run(jobPaths(jobId), () => X.deleteJobFile(user, jobId, fileId), "Deleted");
}

const label = (fd: FormData) => ({ name: String(fd.get("name") ?? ""), color: String(fd.get("color") ?? "gray") as LabelColor });

export async function saveJobLabelAction(companyId: string, labelId: string | null, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(["/settings", "/jobs/board"], () => X.saveJobLabel(user, companyId, labelId, label(fd)));
}

export async function deleteJobLabelAction(companyId: string, labelId: string) {
  const user = await requireOffice();
  return run(["/settings", "/jobs/board"], () => X.deleteJobLabel(user, companyId, labelId), "Deleted");
}

export async function addUsualLabelsAction(companyId: string) {
  const user = await requireOffice();
  return run(["/settings"], () => X.addUsualLabels(user, companyId), "Added");
}

export async function setLeadLabelAction(leadId: string, labelId: string, on: boolean) {
  const user = await requireOffice();
  return run([`/leads/${leadId}`, "/pipeline"], () => X.setLeadLabel(user, leadId, labelId, on));
}

export async function setDealLabelAction(dealId: string, labelId: string, on: boolean) {
  const user = await requireOffice();
  return run([`/sales/${dealId}`, "/sales"], () => X.setDealLabel(user, dealId, labelId, on));
}

export async function startCrewLinkAction(jobId: string) {
  const user = await requireOffice();
  return run([`/jobs/${jobId}/work-order`], () => X.startCrewLink(user, jobId), "Crew link on");
}

export async function stopCrewLinkAction(jobId: string) {
  const user = await requireOffice();
  return run([`/jobs/${jobId}/work-order`], () => X.stopCrewLink(user, jobId), "Crew link off");
}
