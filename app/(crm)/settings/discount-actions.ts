"use server";

import { revalidatePath } from "next/cache";
import { ValidationError } from "@/lib/services/actor";
import { dollars, message, type FormResult } from "@/lib/server/form";
import { saveDiscount, setDiscountActive } from "@/lib/services/discounts";
import { requireOffice } from "@/lib/session";

async function run(fn: () => Promise<unknown>, ok = "Saved"): Promise<FormResult> {
  try {
    await fn();
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  revalidatePath("/quotes", "layout");
  return { ok };
}

function percent(fd: FormData) {
  const raw = String(fd.get("value") ?? "").replace(/[%\s]/g, "");
  if (!/^\d{1,3}(\.\d{0,2})?$/.test(raw) || Number(raw) > 100) throw new ValidationError("The percent should be a number from 0 to 100");
  return Math.round(Number(raw) * 100);
}

export async function saveDiscountAction(companyId: string, id: string | null, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(() => {
    const isPercent = fd.get("kind") === "percent";
    return saveDiscount(user, companyId, id, {
      name: String(fd.get("name") ?? ""),
      percentBps: isPercent ? percent(fd) : null,
      amountCents: isPercent ? null : dollars(fd, "value", "The amount"),
    });
  });
}

export async function setDiscountActiveAction(companyId: string, id: string, active: boolean) {
  const user = await requireOffice();
  return run(() => setDiscountActive(user, companyId, id, active));
}
