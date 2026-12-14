"use server";

import { revalidatePath } from "next/cache";
import { markAlertsSeen } from "@/lib/services/alerts";
import { requireOffice } from "@/lib/session";

export async function markAlertsSeenAction(upToIso: string) {
  const user = await requireOffice();
  const upTo = new Date(upToIso);
  if (Number.isNaN(upTo.getTime()) || upTo.getTime() > Date.now() + 60_000) return;
  await markAlertsSeen(user, upTo);
  revalidatePath("/", "layout");
}
