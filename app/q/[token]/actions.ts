"use server";

// The customer's buttons on their proposal page. The link itself is the key; nothing here signs anyone in.

import { revalidatePath } from "next/cache";
import { message } from "@/lib/server/form";
import { requestMeta } from "@/lib/server/request-meta";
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

export async function rejectQuoteAction(token: string, reason: string) {
  return run(token, () => rejectQuote(token, reason));
}

export async function changesQuoteAction(token: string, text: string) {
  return run(token, () => requestQuoteChanges(token, text));
}
