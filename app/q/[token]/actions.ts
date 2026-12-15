"use server";

// The customer's buttons on their proposal page. The link itself is the key; nothing here signs anyone in.

import { revalidatePath } from "next/cache";
import { message } from "@/lib/server/form";
import { requestMeta } from "@/lib/server/request-meta";
import { acceptChangeOrder, type ChangeOrderSignInput } from "@/lib/services/change-orders";
import { acceptQuote, rejectQuote, requestQuoteChanges, type QuoteSignInput } from "@/lib/services/quotes";

async function run(token: string, fn: () => Promise<unknown>) {
  try {
    await fn();
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(`/q/${token}`);
  return undefined;
}

export async function acceptQuoteAction(token: string, input: QuoteSignInput) {
  const meta = await requestMeta();
  return run(token, () => acceptQuote(token, input, meta));
}

/** The same signing as the change order's own page, without leaving the proposal. */
export async function acceptChangeOrderOnQuoteAction(token: string, changeToken: string, input: ChangeOrderSignInput) {
  const meta = await requestMeta();
  return run(token, () => acceptChangeOrder(changeToken, input, meta));
}

export async function rejectQuoteAction(token: string, reason: string) {
  return run(token, () => rejectQuote(token, reason));
}

export async function changesQuoteAction(token: string, text: string) {
  return run(token, () => requestQuoteChanges(token, text));
}

export async function payDepositAction(token: string, _prev: { error?: string; ok?: string } | undefined, fd: FormData) {
  try {
    const { startDepositCheckout } = await import("@/lib/services/online-payments");
    const url = await startDepositCheckout(token, { method: fd.get("method") === "ach" ? "ach" : "card", amount: String(fd.get("amount") ?? "") });
    return { ok: url };
  } catch (err) {
    return { error: message(err) };
  }
}
