"use server";

// The customer's Pay button on their invoice link. The link itself is the key; nothing here signs anyone in.

import { message } from "@/lib/server/form";
import { revalidatePath } from "next/cache";
import { requestOfflinePayment } from "@/lib/services/invoices";
import { startInvoiceCheckout } from "@/lib/services/online-payments";

export async function payInvoiceAction(token: string, _prev: { error?: string; ok?: string } | undefined, fd: FormData) {
  try {
    const url = await startInvoiceCheckout(token, { method: fd.get("method") === "ach" ? "ach" : "card", amount: String(fd.get("amount") ?? "") });
    return { ok: url };
  } catch (err) {
    return { error: message(err) };
  }
}

/** "I'll pay another way": tells the office, records no payment. */
export async function payOfflineAction(token: string, _prev: { error?: string; ok?: string } | undefined, fd: FormData) {
  try {
    await requestOfflinePayment(token, String(fd.get("note") ?? ""));
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(`/i/${token}`);
  return { ok: "Sent" };
}
