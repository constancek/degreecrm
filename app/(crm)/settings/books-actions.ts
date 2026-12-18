"use server";

// Settings -> Connections -> Books (Admin Kathy). Rules live in lib/services/books-sync.ts.

import { redirect } from "next/navigation";
import { message } from "@/lib/server/form";
import { requireUser } from "@/lib/session";
import { removeKathyKey, saveKathyKey, sendBooksNow } from "@/lib/services/books-sync";

const back = (note: string) => redirect(`/settings?section=connections&books=${encodeURIComponent(note)}#books`);

export async function saveKathyKeyAction(fd: FormData) {
  const user = await requireUser();
  let note: string;
  try {
    const company = await saveKathyKey(user, String(fd.get("companyId") ?? ""), String(fd.get("key") ?? ""));
    note = `Connected to ${company} in Admin Kathy. Press Send now to send past invoices and payments today, or they go tonight.`;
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

export async function sendBooksNowAction(fd: FormData) {
  const user = await requireUser();
  let note: string;
  try {
    const { took, left } = await sendBooksNow(user, String(fd.get("companyId") ?? ""));
    note = `Kathy took ${took}.${left ? ` ${left} still to go (some may be refused, see below): press Send now again.` : " Everything is up to date."}`;
  } catch (err) {
    note = message(err);
  }
  back(note);
}
