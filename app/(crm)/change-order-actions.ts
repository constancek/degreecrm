"use server";

// Bulldog change orders: the office's buttons and dialogs.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { message, signedDollars, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { ValidationError } from "@/lib/services/actor";
import * as C from "@/lib/services/change-orders";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");

function refresh(id?: string) {
  revalidatePath("/change-orders");
  if (id) revalidatePath(`/change-orders/${id}`);
}

async function run(id: string | undefined, fn: () => Promise<unknown>, ok = "Saved"): Promise<FormResult> {
  try {
    await fn();
  } catch (err) {
    return { error: message(err) };
  }
  refresh(id);
  return { ok };
}

/** From an approved proposal (or its job): start a change order and open it. */
export async function newChangeOrderAction(quoteId: string) {
  const user = await requireOffice();
  let id: string;
  try {
    id = (await C.createChangeOrder(user, quoteId)).id;
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  redirect(`/change-orders/${id}`);
}

/** "Add to change order" on an add-on the customer passed on. */
export async function addDeclinedOptionAction(quoteId: string, itemId: string) {
  const user = await requireOffice();
  let id: string;
  try {
    id = (await C.addDeclinedOption(user, quoteId, itemId)).id;
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  redirect(`/change-orders/${id}`);
}

export async function changeOrderMetaAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, async () => {
    const raw = s(fd, "tax").replace(/[%\s]/g, "") || "0";
    if (!/^\d{1,2}(\.\d{0,3})?$/.test(raw)) throw new ValidationError("The tax rate should be a percent, like 6.75");
    await C.saveChangeOrderMeta(user, id, { title: s(fd, "title"), note: s(fd, "note"), taxRateBps: Math.round(Number(raw) * 100) });
  });
}

export async function changeOrderItemAction(id: string, itemId: string | null, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () => {
    const qty = Number(s(fd, "qty").replace(/,/g, "").trim() || "1");
    if (!Number.isFinite(qty)) throw new ValidationError("Quantity isn't a number");
    return C.saveChangeOrderItem(user, id, itemId, { name: s(fd, "name"), description: s(fd, "description"), qty, unit: s(fd, "unit"), unitCents: signedDollars(fd, "price", "Price"), taxable: fd.get("taxable") === "on" });
  });
}

export async function deleteChangeOrderItemAction(id: string, itemId: string) {
  const user = await requireOffice();
  return run(id, () => C.deleteChangeOrderItem(user, id, itemId), "Removed");
}

export async function sendChangeOrderAction(id: string): Promise<{ error?: string; link?: string }> {
  const user = await requireOffice();
  try {
    const r = await C.markChangeOrderSent(user, id);
    refresh(id);
    return { link: r.link };
  } catch (err) {
    return { error: message(err) };
  }
}

export async function textChangeOrderAction(id: string) {
  const user = await requireOffice();
  return run(id, () => C.textChangeOrder(user, id), "Texted");
}

export async function acceptChangeOrderAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () => C.acceptChangeOrderWithoutSignature(user, id, { signerName: s(fd, "signerName"), note: s(fd, "note") }), "Marked accepted");
}

export async function cancelChangeOrderAction(id: string) {
  const user = await requireOffice();
  return run(id, () => C.cancelChangeOrder(user, id), "Cancelled");
}

export async function deleteChangeOrderAction(id: string) {
  const user = await requireOffice();
  let quoteId: string;
  try {
    quoteId = (await C.deleteChangeOrder(user, id)).quoteId;
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  redirect(`/quotes/${quoteId}`);
}

export async function changeOrderInvoiceAction(id: string) {
  const user = await requireOffice();
  return run(id, () => C.draftChangeOrderInvoice(user, id), "Draft invoice made");
}
