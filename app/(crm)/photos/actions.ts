"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { message } from "@/lib/server/form";
import { PHOTO_CATEGORIES, deletePhoto, getPhoto, parseTargetValue, refilePhoto, setPhotoNote, type PhotoCategory } from "@/lib/services/photos";
import { requireUser } from "@/lib/session";

function refresh(id: string) {
  revalidatePath("/photos");
  revalidatePath(`/photos/${id}`);
}

/** Moves a photo: `value` is "lead:<id>" / "deal:<id>" / "job:<id>", empty for Uncategorized. */
export async function refilePhotoAction(id: string, category: string, value: string): Promise<{ error?: string } | undefined> {
  const user = await requireUser();
  if (!PHOTO_CATEGORIES.includes(category as PhotoCategory)) return { error: "Pick a category" };
  try {
    const p = await getPhoto(user, id);
    await refilePhoto(user, id, { category: category as PhotoCategory, companyId: p.companyId, ...parseTargetValue(category as PhotoCategory, value) });
  } catch (e) {
    return { error: message(e) };
  }
  refresh(id);
}

export async function setPhotoNoteAction(id: string, note: string): Promise<{ error?: string } | undefined> {
  const user = await requireUser();
  try {
    await setPhotoNote(user, id, note);
  } catch (e) {
    return { error: message(e) };
  }
  refresh(id);
}

export async function deletePhotoAction(id: string, back: string): Promise<{ error?: string } | undefined> {
  const user = await requireUser();
  try {
    await deletePhoto(user, id);
  } catch (e) {
    return { error: message(e) };
  }
  refresh(id);
  redirect(back.startsWith("/") && !back.startsWith("//") ? back : "/photos");
}
