"use server";

// Customers, their equipment, and service plans.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dollars, message, type FormResult } from "@/lib/server/form";
import { addAddress, addContact, createCustomer, deleteContact, deleteCustomer, saveEquipment, updateCustomer, type CustomerInput } from "@/lib/services/customers";
import { importCustomers, previewCustomerImport, type ImportSummary } from "@/lib/services/customer-import";
import { createLead } from "@/lib/services/leads";
import { bookPlanVisit, cancelPlan, recordPlanPayment, renewPlan, savePlanTemplate, setPlanVisitDone, startPlan, undoPlanPayment, type TemplateInput } from "@/lib/services/plans";
import { bookRecurringVisit, setRecurringVisit, startRecurringWork, stopRecurringWork, type RecurringWorkInput } from "@/lib/services/recurring-work";
import { requireOffice, requireUser, type StaffActor } from "@/lib/session";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");

async function run(fn: (user: StaffActor) => Promise<unknown>): Promise<{ error?: string; ok?: string }> {
  const user = await requireOffice();
  try {
    await fn(user);
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath("/customers", "layout");
  revalidatePath("/plans");
  return { ok: "Saved" };
}
/** Like run, then opens the page `fn` returns. */
async function go(fn: (user: StaffActor) => Promise<string>): Promise<{ error?: string; ok?: string }> {
  let to = "";
  const r = await run(async (u) => {
    to = await fn(u);
  });
  if (r.error) return r;
  redirect(to);
}

const customer = (fd: FormData): CustomerInput => ({
  name: s(fd, "name"),
  phone: s(fd, "phone"),
  email: s(fd, "email"),
  type: s(fd, "type") as CustomerInput["type"],
  notes: s(fd, "notes"),
  tags: s(fd, "tags"),
  billTo: s(fd, "billTo"),
  referredBy: s(fd, "referredBy"),
  doNotService: fd.get("doNotService") === "on",
  doNotServiceReason: s(fd, "doNotServiceReason"),
  // Only when the form shows them (Bulldog's contact form); left out = unchanged.
  ...Object.fromEntries((["contactKind", "leadSource", "ownerId", "website", "fax", "emailLabel", "phoneLabel"] as const).filter((k) => fd.has(k)).map((k) => [k, s(fd, k)])),
});
export async function createCustomerAction(_prev: FormResult, fd: FormData): Promise<FormResult> {
  return go(async (u) => `/customers/${(await createCustomer(u, customer(fd))).id}`);
}
export async function updateCustomerAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) => updateCustomer(u, id, customer(fd)));
}
export async function deleteCustomerAction(id: string) {
  return go(async (u) => {
    await deleteCustomer(u, id);
    return "/customers";
  });
}
export async function addContactAction(customerId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) => addContact(u, customerId, { name: s(fd, "name"), label: s(fd, "label"), phone: s(fd, "phone"), email: s(fd, "email") }));
}
export async function deleteContactAction(id: string) {
  return run((u) => deleteContact(u, id));
}
export async function addAddressAction(customerId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) => addAddress(u, customerId, { street: s(fd, "street"), unit: s(fd, "unit"), city: s(fd, "city"), state: s(fd, "state"), zip: s(fd, "zip"), notes: s(fd, "notes") }));
}
export async function customerLeadAction(customerId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return go(async (u) => `/leads/${(await createLead(u, { customerId, propertyId: s(fd, "propertyId") || undefined, title: s(fd, "title"), trade: s(fd, "trade") as "hvac", source: "repeat_customer" })).id}`);
}
/** Techs use this too, from a visit. */
export async function saveEquipmentAction(propertyId: string, id: string | undefined, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireUser();
  try {
    await saveEquipment(user, { propertyId, id }, {
      kind: s(fd, "kind"),
      make: s(fd, "make"),
      model: s(fd, "model"),
      serial: s(fd, "serial"),
      location: s(fd, "location"),
      installedOn: s(fd, "installedOn"),
      lastServicedOn: s(fd, "lastServicedOn"),
      warrantyUntil: s(fd, "warrantyUntil"),
      notes: s(fd, "notes"),
      removed: fd.get("removed") === "on",
    });
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath("/customers", "layout");
  revalidatePath("/my-day", "layout");
  return { ok: "Saved" };
}

// ---- Plans -----------------------------------------------------------------------------

export async function savePlanTemplateAction(id: string | undefined, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) =>
    savePlanTemplate(u, id, {
      name: s(fd, "name"),
      description: s(fd, "description"),
      trade: s(fd, "trade") as TemplateInput["trade"],
      priceCents: dollars(fd, "price", "The price"),
      billing: s(fd, "billing") as TemplateInput["billing"],
      visitsPerYear: Number(s(fd, "visitsPerYear") || "0"),
      active: fd.get("active") === "on",
    }),
  );
}
export async function startPlanAction(customerId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) => startPlan(u, customerId, { templateId: s(fd, "templateId"), propertyId: s(fd, "propertyId"), startsOn: s(fd, "startsOn"), notes: s(fd, "notes") }));
}
export async function renewPlanAction(id: string) {
  return run((u) => renewPlan(u, id));
}
export async function cancelPlanAction(id: string) {
  return run((u) => cancelPlan(u, id));
}
export async function bookPlanVisitAction(id: string) {
  return go(async (u) => `/leads/${await bookPlanVisit(u, id)}`);
}
export async function planVisitDoneAction(id: string, done: boolean) {
  return run((u) => setPlanVisitDone(u, id, done));
}
export async function planPaymentAction(billId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) => recordPlanPayment(u, billId, { paidOn: s(fd, "paidOn"), method: s(fd, "method"), reference: s(fd, "reference") }));
}
export async function undoPlanPaymentAction(billId: string) {
  return run((u) => undoPlanPayment(u, billId));
}

/** The import page's two steps: what the file would add, then adding it. */
export async function previewImportAction(text: string): Promise<ImportSummary | { error: string }> {
  const user = await requireOffice();
  try {
    return await previewCustomerImport(user, String(text));
  } catch (e) {
    return { error: message(e) };
  }
}
export async function importCustomersAction(text: string): Promise<ImportSummary | { error: string }> {
  const user = await requireOffice();
  try {
    const done = await importCustomers(user, String(text));
    revalidatePath("/customers", "layout");
    return done;
  } catch (e) {
    return { error: message(e) };
  }
}

// Recurring work (Degree).
export async function startRecurringAction(customerId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) =>
    startRecurringWork(u, customerId, {
      title: s(fd, "title"),
      trade: s(fd, "trade") as RecurringWorkInput["trade"],
      propertyId: s(fd, "propertyId"),
      rule: s(fd, "rule") as RecurringWorkInput["rule"],
      startsOn: s(fd, "startsOn"),
      endsOn: s(fd, "endsOn"),
      notes: s(fd, "notes"),
    }),
  );
}
export async function stopRecurringAction(id: string) {
  return run((u) => stopRecurringWork(u, id));
}
export async function bookRecurringVisitAction(id: string) {
  return go(async (u) => `/leads/${await bookRecurringVisit(u, id)}`);
}
export async function recurringVisitAction(id: string, change: "done" | "not_done" | "skip" | "unskip") {
  return run((u) => setRecurringVisit(u, id, change));
}
