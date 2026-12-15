"use server";

import { OPT_OUTS, type OptOutKey } from "@/lib/auto-messages";
import { saveOptOutsByToken } from "@/lib/services/drips";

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
