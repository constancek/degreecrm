"use server";

// Settings -> PDF options and Settings -> Proposal page (Bulldog). Rules live in lib/services/company-look.ts.

import { revalidatePath } from "next/cache";
import { DISPLAY_FLAG_KEYS, PROPOSAL_SECTIONS, WORK_ORDER_SHOW } from "@/lib/company-look";
import { message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import * as L from "@/lib/services/company-look";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const on = (fd: FormData, k: string) => fd.get(k) === "on";

async function run(fn: () => Promise<unknown>, ok = "Saved"): Promise<FormResult> {
  try {
    await fn();
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  return { ok };
}

const cols = (fd: FormData, p: string) => ({ note: on(fd, `${p}.note`), qty: on(fd, `${p}.qty`), price: on(fd, `${p}.price`), subtotal: on(fd, `${p}.subtotal`), tax: on(fd, `${p}.tax`) });

export async function docStyleAction(companyId: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(() =>
    L.saveDocStyle(user, companyId, {
      color: s(fd, "color"),
      font: s(fd, "font"),
      logoSize: s(fd, "logoSize"),
      footerSize: s(fd, "footerSize"),
      quote: { columns: cols(fd, "quote"), signatureLine: on(fd, "quote.signatureLine"), links: on(fd, "quote.links") },
      invoice: { columns: cols(fd, "invoice"), payLink: on(fd, "invoice.payLink"), links: on(fd, "invoice.links"), openInvoices: on(fd, "invoice.openInvoices") },
      workOrder: Object.fromEntries(Object.keys(WORK_ORDER_SHOW).map((k) => [k, on(fd, `workOrder.${k}`)])),
    }),
  );
}

export async function brandLinksAction(companyId: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(() =>
    L.saveBrandLinks(user, companyId, {
      website: s(fd, "website"),
      reviewUrl: s(fd, "reviewUrl"),
      socials: { facebook: s(fd, "facebook"), instagram: s(fd, "instagram"), linkedin: s(fd, "linkedin"), x: s(fd, "x") },
    }),
  );
}

export async function proposalPageAction(companyId: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  const order = fd
    .getAll("order")
    .map(String)
    .filter((k) => k in PROPOSAL_SECTIONS);
  return run(() =>
    L.saveProposalPage(user, companyId, {
      order,
      about: { on: on(fd, "about.on"), heading: s(fd, "about.heading"), body: s(fd, "about.body") },
      trust: [0, 1, 2].map((i) => ({ icon: s(fd, `trust.${i}.icon`) || null, title: s(fd, `trust.${i}.title`), description: s(fd, `trust.${i}.description`) })),
      proof: { projects: s(fd, "proof.projects"), years: s(fd, "proof.years"), rating: s(fd, "proof.rating") },
      defaults: Object.fromEntries(DISPLAY_FLAG_KEYS.map((k) => [k, on(fd, `defaults.${k}`)])),
    }),
  );
}

export async function brandImageAction(companyId: string, kind: L.BrandImage, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const file = fd.get("image");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a picture first" };
  return run(async () => L.saveBrandImage(user, companyId, kind, { body: Buffer.from(await file.arrayBuffer()), contentType: file.type }), "Picture updated");
}

export async function removeBrandImageAction(companyId: string, kind: L.BrandImage): Promise<FormResult> {
  const user = await requireOffice();
  return run(() => L.removeBrandImage(user, companyId, kind), "Picture removed");
}

export async function addCompanyDocumentAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  const file = fd.get("file");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose a file first" };
  return run(async () => L.addCompanyDocument(user, companyId, { category: s(fd, "category"), name: s(fd, "name") || file.name }, { body: Buffer.from(await file.arrayBuffer()), contentType: file.type }), "Document added");
}

export async function deleteCompanyDocumentAction(id: string): Promise<FormResult> {
  const user = await requireOffice();
  return run(() => L.deleteCompanyDocument(user, id), "Document removed");
}
