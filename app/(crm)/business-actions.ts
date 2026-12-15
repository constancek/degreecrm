"use server";

// Businesses (commercial accounts) and the contact list's bulk actions.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { message, type FormResult } from "@/lib/server/form";
import { addBusinessContact, createBusiness, newBusinessContact, removeBusinessContact, setBusinessesArchived, setPrimaryContact, updateBusiness, type BusinessInput } from "@/lib/services/businesses";
import { addChannel, labelAddress, removeChannel, setCustomersArchived } from "@/lib/services/customers";
import { requireOffice, type StaffActor } from "@/lib/session";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");
/** Back to the list as it was filtered (`back` = its query string), with any error. */
function backTo(path: string, fd: FormData, error?: string) {
  const qs = new URLSearchParams(s(fd, "back"));
  qs.delete("error");
  if (error) qs.set("error", error);
  const q = qs.toString();
  redirect(`${path}${q ? `?${q}` : ""}`);
}

async function run(fn: (user: StaffActor) => Promise<unknown>): Promise<{ error?: string; ok?: string }> {
  const user = await requireOffice();
  try {
    await fn(user);
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath("/businesses", "layout");
  revalidatePath("/customers", "layout");
  return { ok: "Saved" };
}

const business = (fd: FormData): BusinessInput => ({
  legalName: s(fd, "legalName"),
  dba: s(fd, "dba"),
  showDba: fd.get("showDba") === "on",
  industry: s(fd, "industry"),
  email: s(fd, "email"),
  phone: s(fd, "phone"),
  street: s(fd, "street"),
  unit: s(fd, "unit"),
  city: s(fd, "city"),
  state: s(fd, "state"),
  zip: s(fd, "zip"),
  billingSame: fd.get("billingSame") === "on",
  billStreet: s(fd, "billStreet"),
  billUnit: s(fd, "billUnit"),
  billCity: s(fd, "billCity"),
  billState: s(fd, "billState"),
  billZip: s(fd, "billZip"),
  notes: s(fd, "notes"),
  contactMode: (s(fd, "contactMode") || "keep") as BusinessInput["contactMode"],
  contactId: s(fd, "contactId"),
  contactName: s(fd, "contactName"),
  contactEmail: s(fd, "contactEmail"),
  contactPhone: s(fd, "contactPhone"),
});

export async function createBusinessAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  let id = "";
  const r = await run(async (u) => {
    id = (await createBusiness(u, companyId, business(fd))).id;
  });
  if (r.error) return r;
  redirect(`/businesses/${id}`);
}
export async function updateBusinessAction(id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) => updateBusiness(u, id, business(fd)));
}
export async function archiveBusinessAction(companyId: string, id: string, archived: boolean) {
  return run((u) => setBusinessesArchived(u, companyId, [id], archived));
}
/** The list's Bulk actions -> Archive selected (a plain form post of the ticked rows). */
export async function bulkArchiveBusinessesAction(companyId: string, fd: FormData) {
  const r = await run((u) => setBusinessesArchived(u, companyId, fd.getAll("id").map(String), true));
  backTo("/businesses", fd, r.error);
}
export async function addBusinessContactAction(businessId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) => (s(fd, "mode") === "new" ? newBusinessContact(u, businessId, { name: s(fd, "contactName"), email: s(fd, "contactEmail"), phone: s(fd, "contactPhone") }) : addBusinessContact(u, businessId, s(fd, "contactId"))));
}
export async function removeBusinessContactAction(businessId: string, customerId: string) {
  return run((u) => removeBusinessContact(u, businessId, customerId));
}
export async function primaryContactAction(businessId: string, customerId: string) {
  return run((u) => setPrimaryContact(u, businessId, customerId));
}

// ---- Contacts --------------------------------------------------------------------------

/** Contact list: Bulk actions -> Archive selected. */
export async function bulkArchiveCustomersAction(fd: FormData) {
  const r = await run((u) => setCustomersArchived(u, fd.getAll("id").map(String), true));
  backTo("/customers", fd, r.error);
}
export async function archiveCustomerAction(id: string, archived: boolean) {
  return run((u) => setCustomersArchived(u, [id], archived));
}
export async function addChannelAction(customerId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) => addChannel(u, customerId, { kind: s(fd, "kind") as "email", value: s(fd, "value"), label: s(fd, "label") }));
}
export async function removeChannelAction(id: string) {
  return run((u) => removeChannel(u, id));
}
export async function labelAddressAction(propertyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  return run((u) => labelAddress(u, propertyId, s(fd, "label")));
}
