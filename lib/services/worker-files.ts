// Crew files (ID photos, insurance, licenses): validated, then kept in the private blob store.

import { db } from "@/lib/db";
import type { DocInfo } from "@/lib/crew-labels";
import { randomToken } from "@/lib/crypto";
import { getBlobStore } from "@/lib/integrations/blob";
import type { WorkerDocKind } from "@/generated/prisma/enums";
import { ValidationError } from "./actor";

/** Vercel caps request bodies at 4.5 MB. Phones shrink photos before sending. */
export const MAX_UPLOAD = 4 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif", "application/pdf"];
const INFO_KEYS = ["carrier", "policyNumber", "licenseNumber", "licenseState", "note"] as const;

export async function saveWorkerFile(workerId: string, kind: WorkerDocKind, form: FormData, by: { fromWorker: boolean; name: string }) {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0) throw new ValidationError("Pick a photo or file");
  if (file.size > MAX_UPLOAD) throw new ValidationError("That file is too big (4 MB max). Try a photo instead of a scan.");
  if (!TYPES.includes(file.type)) throw new ValidationError("Use a photo (JPG or PNG) or a PDF");
  const expiresOn = String(form.get("expiresOn") ?? "").trim();
  if (expiresOn && (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn) || Number.isNaN(Date.parse(expiresOn)))) throw new ValidationError("Check the expiration date");
  if (!expiresOn && ["coi", "wc_cert", "license"].includes(kind)) throw new ValidationError("Add the expiration date");
  const info: DocInfo = {};
  for (const k of INFO_KEYS) {
    const v = String(form.get(k) ?? "").trim().slice(0, 120);
    if (v) info[k] = v;
  }
  const blobPath = `crew/${workerId}/${randomToken()}`;
  await getBlobStore().put(blobPath, Buffer.from(await file.arrayBuffer()), file.type);
  // A worker re-sending the same thing replaces their earlier one. Office uploads are kept side by side.
  const old = by.fromWorker ? await db.workerDocument.findMany({ where: { workerId, kind, fromWorker: true } }) : [];
  const [doc] = await db.$transaction([
    db.workerDocument.create({
      data: { workerId, kind, filename: file.name.slice(0, 160) || "upload", mime: file.type, size: file.size, blobPath, expiresOn: expiresOn || null, info, fromWorker: by.fromWorker, addedByName: by.name },
    }),
    db.workerDocument.deleteMany({ where: { id: { in: old.map((d) => d.id) } } }),
  ]);
  for (const d of old) await getBlobStore().del(d.blobPath);
  return doc;
}

export async function removeWorkerFile(doc: { id: string; blobPath: string }) {
  await db.workerDocument.delete({ where: { id: doc.id } });
  await getBlobStore().del(doc.blobPath);
}
