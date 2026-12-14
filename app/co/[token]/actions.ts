"use server";

// The customer's Approve button on a change order. The link itself is the key; nothing here signs anyone in.

import { revalidatePath } from "next/cache";
import { message } from "@/lib/server/form";
import { requestMeta } from "@/lib/server/request-meta";
import { acceptChangeOrder, type ChangeOrderSignInput } from "@/lib/services/change-orders";

export async function acceptChangeOrderAction(token: string, input: ChangeOrderSignInput) {
  const meta = await requestMeta();
  try {
    await acceptChangeOrder(token, input, meta);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(`/co/${token}`);
  return undefined;
}
