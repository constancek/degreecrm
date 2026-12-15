"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dollars, message, type FormResult } from "@/lib/server/form";
import { addInvoiceFile, deleteInvoiceFile, saveInvoiceNote, setInvoiceFileShared, createInvoiceWithJob, applyAdjustment, removeAdjustment, saveInvoiceDetails, createInvoice, deleteDraftInvoice, deleteInvoicePayment, markSent, recordInvoicePayment, saveInvoice, saveInvoiceSettings, textInvoice, voidInvoice, type InvoiceInput, type InvoicePaymentInput } from "@/lib/services/invoices";
import { sendReceipt } from "@/lib/services/outbound";
import { removeCompanyLogo, saveCompanyLogo } from "@/lib/services/companies";
import { requireOffice, type StaffActor } from "@/lib/session";
import { ValidationError } from "@/lib/services/actor";

async function run(id: string, fn: (user: StaffActor) => Promise<unknown>): Promise<{ error?: string; ok?: string }> {
  const user = await requireOffice();
  try {
    await fn(user);
  } catch (e) {
    // A text can fail after the invoice was opened to the customer.
    revalidatePath(`/invoices/${id}`);
    return { error: message(e) };
  }
  revalidatePath(`/invoices/${id}`);
  revalidatePath("/invoices");
  revalidatePath("/jobs/[id]", "page");
  return { ok: "Saved" };
}

export async function createInvoiceAction(jobId: string): Promise<FormResult> {
  const user = await requireOffice();
  let id: string;
  try {
    id = (await createInvoice(user, jobId)).id;
  } catch (e) {
    return { error: message(e) };
  }
  redirect(`/invoices/${id}`);
}
export async function saveInvoiceAction(id: string, input: InvoiceInput, version: number): Promise<{ error: string } | { version: number }> {
  let saved = version;
  const r = await run(id, async (u) => {
    saved = (await saveInvoice(u, id, input, version)).version;
  });
  return r.error ? { error: r.error } : { version: saved };
}
export async function markSentAction(id: string) {
  return run(id, (u) => markSent(u, id));
}
export async function textInvoiceAction(id: string) {
  return run(id, (u) => textInvoice(u, id));
}
export async function voidInvoiceAction(id: string) {
  return run(id, (u) => voidInvoice(u, id));
}
export async function deleteInvoiceAction(id: string): Promise<FormResult> {
  const user = await requireOffice();
  let jobId: string;
  try {
    jobId = (await deleteDraftInvoice(user, id)).jobId;
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath("/invoices");
  redirect(`/jobs/${jobId}`);
}
/** Records a typed-in payment from the form fields (components/invoices/payment-fields.tsx), then sends the receipts asked for. */
async function receive(u: StaffActor, id: string, fd: FormData) {
  const s = (k: string) => String(fd.get(k) ?? "");
  const p = await recordInvoicePayment(u, id, { amountCents: dollars(fd, "amount", "The amount"), paidOn: s("paidOn"), method: s("method") as InvoicePaymentInput["method"], reference: s("reference"), note: s("note"), isDeposit: fd.get("isDeposit") === "on" });
  // The payment stands either way; a receipt that can't go is logged under the payment with the reason.
  if (fd.get("emailReceipt") === "on") await sendReceipt(u, p.id, "email");
  if (fd.get("textReceipt") === "on") await sendReceipt(u, p.id, "sms");
}
export async function invoicePaymentAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run(id, (u) => receive(u, id, fd));
}
/** Invoices -> Actions -> Receive payment: the invoice is picked in the form. */
export async function receivePaymentAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  const id = String(fd.get("invoiceId") ?? "");
  if (!id) return { error: "Pick an invoice" };
  return run(id, (u) => receive(u, id, fd));
}
/** Invoices -> New invoice: an open job, or a new job made in the same step; then the editor. */
export async function newInvoiceAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const s = (k: string) => String(fd.get(k) ?? "").trim();
  let id: string;
  try {
    const jobId = s("jobId");
    id = (
      await createInvoiceWithJob(user, companyId, {
        jobId: jobId || undefined,
        salespersonId: s("salespersonId") || null,
        job: jobId
          ? undefined
          : { title: s("title"), customerName: s("customerName"), customerPhone: s("customerPhone"), customerEmail: s("customerEmail"), street: s("street"), city: s("city"), state: s("state"), zip: s("zip"), status: "in_progress", contractCents: 0, materialsBudgetCents: 0, startDate: "", endDate: "", notes: "" },
      })
    ).id;
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath("/invoices");
  redirect(`/invoices/${id}`);
}
export async function deleteInvoicePaymentAction(id: string, paymentId: string) {
  return run(id, (u) => deleteInvoicePayment(u, paymentId));
}
export async function saveInvoiceSettingsAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await saveInvoiceSettings(user, companyId, { payInstructions: String(fd.get("payInstructions") ?? ""), invoiceDueDays: Number(String(fd.get("invoiceDueDays") ?? "").trim() || "NaN") });
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath("/settings");
  return { ok: "Saved" };
}

export async function uploadCompanyLogoAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const file = fd.get("logo");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an image first" };
  try {
    await saveCompanyLogo(user, companyId, { body: Buffer.from(await file.arrayBuffer()), contentType: file.type });
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath("/settings");
  return { ok: "Logo updated" };
}

export async function removeCompanyLogoAction(companyId: string): Promise<{ error?: string } | undefined> {
  const user = await requireOffice();
  try {
    await removeCompanyLogo(user, companyId);
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath("/settings");
}

/** "12.5" / "12.5%" -> 1250 basis points, 0.01 to 100. */
function percentBps(raw: string): number {
  const s = raw.replace(/[%\s]/g, "");
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(s) || Number(s) <= 0 || Number(s) > 100) throw new ValidationError("Enter a percent from 0.01 to 100");
  return Math.round(Number(s) * 100);
}

/** Apply Late Fee / Apply Discount. type "percent" reads `percent`, "fixed" reads `amount`. */
export async function applyAdjustmentAction(id: string, kind: "late_fee" | "discount", _prev: FormResult, fd: FormData): Promise<FormResult> {
  const s = (k: string) => String(fd.get(k) ?? "");
  return run(id, (u) => {
    const type = s("type") === "percent" ? "percent" : "fixed";
    const value = type === "percent" ? percentBps(s("percent")) : dollars(fd, "amount", "The amount");
    return applyAdjustment(u, id, { kind, type, value, name: s("name"), note: s("note") });
  });
}
export async function removeAdjustmentAction(id: string, adjustmentId: string) {
  return run(id, (u) => removeAdjustment(u, adjustmentId));
}
export async function saveInvoiceDetailsAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const s = (k: string) => String(fd.get(k) ?? "");
  return run(id, (u) => saveInvoiceDetails(u, id, { number: s("number"), salespersonId: s("salespersonId") || null, propertyId: s("propertyId") || null, quantityOnly: fd.get("quantityOnly") === "on" }));
}
export async function saveInvoiceNoteAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run(id, (u) => saveInvoiceNote(u, id, String(fd.get("companyNote") ?? "")));
}
export async function addInvoiceFileAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const f = fd.get("file");
  return run(id, async (u) => {
    if (!(f instanceof File) || !f.size) throw new ValidationError("Pick a file");
    await addInvoiceFile(u, id, { name: f.name, type: f.type, bytes: Buffer.from(await f.arrayBuffer()) });
  });
}
export async function shareInvoiceFileAction(id: string, fileId: string, shared: boolean) {
  return run(id, (u) => setInvoiceFileShared(u, id, fileId, shared));
}
export async function deleteInvoiceFileAction(id: string, fileId: string) {
  return run(id, (u) => deleteInvoiceFile(u, id, fileId));
}
