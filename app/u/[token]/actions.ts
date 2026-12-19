"use server";

import { OPT_OUTS, type OptOutKey } from "@/lib/auto-messages";
import { saveEmailChoicesByToken, saveOptOutsByToken } from "@/lib/services/drips";

export async function saveOptOutsAction(token: string, _prev: { ok?: string; error?: string } | undefined, fd: FormData) {
  const all = fd.get("all") === "on";
  const values = Object.fromEntries(OPT_OUTS.map((o) => [o.key, all || fd.get(o.key) === "on"])) as Record<OptOutKey, boolean>;
  try {
    await saveOptOutsByToken(token, values);
    return { ok: "Saved. Thank you." };
  } catch {
    return { error: "This link isn't valid any more." };
  }
}

/** Email Settings (portal and unsubscribe link): the three switches. */
export async function saveEmailChoicesAction(token: string, _prev: { ok?: string; error?: string } | undefined, fd: FormData) {
  try {
    await saveEmailChoicesByToken(token, { all: fd.get("all") === "on", job: fd.get("job") === "on", marketing: fd.get("marketing") === "on" });
    return { ok: "Your settings are saved. Thank you." };
  } catch {
    return { error: "This link isn't valid any more." };
  }
}
