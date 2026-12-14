"use server";

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { FIELD_RECORDS, saveCustomField, saveRecordFields, setCustomFieldActive, type FieldRecord } from "@/lib/services/custom-fields";
import { requireOffice } from "@/lib/session";

const PAGE: Record<FieldRecord, string> = { customer: "/customers", job: "/jobs", lead: "/leads", deal: "/sales" };

export async function saveRecordFieldsAction(record: FieldRecord, id: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  if (!FIELD_RECORDS.includes(record)) return { error: "Unknown record" };
  const values: Record<string, string> = {};
  for (const [k, v] of fd.entries()) if (k.startsWith("cf_")) values[k.slice(3)] = String(v);
  try {
    await saveRecordFields(user, record, id, values);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(`${PAGE[record]}/${id}`);
  return { ok: "Saved" };
}

export async function saveCustomFieldAction(companyId: string, id: string | null, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const s = (k: string) => String(fd.get(k) ?? "");
  try {
    await saveCustomField(user, companyId, id, { record: s("record"), label: s("label"), kind: s("kind"), optionsText: s("options") });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  return { ok: "Saved" };
}

export async function setCustomFieldActiveAction(companyId: string, id: string, active: boolean): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await setCustomFieldActive(user, companyId, id, active);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  return { ok: "Saved" };
}
