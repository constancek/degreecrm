"use server";

// Bulldog chat: reply from the company number, mark a conversation read.

import { revalidatePath } from "next/cache";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { markChatRead, sendChat } from "@/lib/services/chat";

export async function sendChatAction(companyId: string, customerId: string, _p: FormResult | undefined, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    const ok = await sendChat(user, companyId, customerId, String(fd.get("body") ?? ""));
    revalidatePath("/chat");
    return { ok };
  } catch (err) {
    return { error: message(err) };
  }
}

export async function markChatReadAction(companyId: string, customerId: string, upTo: string) {
  const user = await requireOffice();
  await markChatRead(user, companyId, customerId, new Date(upTo)).catch(() => undefined);
  revalidatePath("/", "layout");
}
