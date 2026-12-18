"use server";

// Settings -> Connections -> Books (Admin Kathy). Rules live in lib/services/books-sync.ts.

import { redirect } from "next/navigation";
import { message } from "@/lib/server/form";
import { requireUser } from "@/lib/session";
import { removeKathyKey, saveKathyKey } from "@/lib/services/books-sync";

const back = (note: string) => redirect(`/settings?section=connections&books=${encodeURIComponent(note)}#books`);

export async function saveKathyKeyAction(fd: FormData) {
  const user = await requireUser();
  let note: string;
  try {
    const company = await saveKathyKey(user, String(fd.get("companyId") ?? ""), String(fd.get("key") ?? ""));
    note = `Connected to ${company} in Admin Kathy. Invoices and payments, past ones too, go over within 10 minutes.`;
  } catch (err) {
    note = message(err);
  }
  back(note);
}

export async function removeKathyKeyAction(fd: FormData) {
  const user = await requireUser();
  let note = "Disconnected. What Kathy already has stays there.";
  try {
    await removeKathyKey(user, String(fd.get("companyId") ?? ""));
  } catch (err) {
    note = message(err);
  }
  back(note);
}
