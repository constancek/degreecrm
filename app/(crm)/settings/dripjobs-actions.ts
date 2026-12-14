"use server";

import { revalidatePath } from "next/cache";
import { message } from "@/lib/server/form";
import { importDripJobs, previewDripJobsImport, type DripJobsSummary } from "@/lib/services/dripjobs-import";
import { requireOwner } from "@/lib/session";

export async function previewDripJobsAction(text: string): Promise<DripJobsSummary | { error: string }> {
  const user = await requireOwner();
  try {
    return await previewDripJobsImport(user, String(text));
  } catch (e) {
    return { error: message(e) };
  }
}

export async function importDripJobsAction(text: string): Promise<DripJobsSummary | { error: string }> {
  const user = await requireOwner();
  try {
    const done = await importDripJobs(user, String(text));
    revalidatePath("/", "layout");
    return done;
  } catch (e) {
    return { error: message(e) };
  }
}
