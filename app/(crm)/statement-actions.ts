"use server";

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { createStatement } from "@/lib/services/statements";
import { requireOffice } from "@/lib/session";

/** Customer page -> Statements -> Make statement. */
export async function createStatementAction(companyId: string, customerId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const s = (k: string) => String(fd.get(k) ?? "");
  try {
    await createStatement(user, companyId, customerId, s("kind") === "range" ? { kind: "range", fromOn: s("fromOn"), toOn: s("toOn") } : { kind: "current" });
  } catch (e) {
    return { error: message(e) };
  }
  revalidatePath(`/customers/${customerId}`);
  return { ok: "Statement made" };
}
