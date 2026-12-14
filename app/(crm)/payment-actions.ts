"use server";

// Settings -> Payments, and the per-invoice / per-proposal online payment choices.

import { revalidatePath } from "next/cache";
import { parseDollars, parseRate } from "@/lib/money";
import type { PayOptions } from "@/lib/payment-options";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { ValidationError } from "@/lib/services/actor";
import { savePaymentSettings, setPayOptions } from "@/lib/services/online-payments";

const on = (fd: FormData, k: string) => fd.get(k) === "on";
function pct(fd: FormData, k: string, label: string) {
  const raw = String(fd.get(k) ?? "").trim();
  if (!raw) return 0;
  const v = parseRate(raw);
  if (v === null) throw new ValidationError(`${label} should be a percent, like 3.1`);
  return v;
}
const options = (fd: FormData, p: string): PayOptions => ({ card: on(fd, `${p}card`), ach: on(fd, `${p}ach`), alt: on(fd, `${p}alt`), waiveCardFee: on(fd, `${p}waiveCardFee`), waiveAchFee: on(fd, `${p}waiveAchFee`) });

export async function paymentSettingsAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    const cap = String(fd.get("achFeeMax") ?? "").trim();
    const achFeeMaxCents = cap ? parseDollars(cap) : null;
    if (cap && achFeeMaxCents === null) throw new ValidationError("The ACH fee cap should be an amount, like 5.00");
    await savePaymentSettings(user, companyId, {
      cardOn: on(fd, "cardOn"),
      cardFeeBps: pct(fd, "cardFee", "The card fee"),
      achOn: on(fd, "achOn"),
      achFeeBps: pct(fd, "achFee", "The ACH fee"),
      achFeeMaxCents,
      altOn: on(fd, "altOn"),
      altLabel: String(fd.get("altLabel") ?? ""),
      altQuoteText: String(fd.get("altQuoteText") ?? ""),
      financingText: String(fd.get("financingText") ?? ""),
      deposit: options(fd, "deposit."),
      invoice: options(fd, "invoice."),
    });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  return { ok: "Saved" };
}

export async function payOptionsAction(what: { invoiceId?: string; quoteId?: string }, path: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await setPayOptions(user, what, fd.get("useDefaults") === "on" ? null : options(fd, ""));
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(path);
  return { ok: "Saved" };
}
