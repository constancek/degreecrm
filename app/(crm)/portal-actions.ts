"use server";

// Bulldog customer portal link: make it or turn it off. Nothing is sent; the office copies the link.

import { revalidatePath } from "next/cache";
import { message } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { openPortal, revokePortal } from "@/lib/services/portal";

export async function openPortalAction(customerId: string, companyId: string) {
  const user = await requireOffice();
  try {
    await openPortal(user, customerId, companyId);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(`/customers/${customerId}`);
}

export async function revokePortalAction(customerId: string, companyId: string) {
  const user = await requireOffice();
  try {
    await revokePortal(user, customerId, companyId);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(`/customers/${customerId}`);
}
