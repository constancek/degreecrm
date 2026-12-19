"use server";

// Bulldog proposals: the builder's buttons and dialogs.

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { dollars, signedDollars, message, type FormResult } from "@/lib/server/form";
import { requireOffice } from "@/lib/session";
import { ValidationError } from "@/lib/services/actor";
import * as Q from "@/lib/services/quotes";
import { bulkCatalog, duplicateCatalogItem, renameCategory } from "@/lib/services/catalog";
import { writeLineItem } from "@/lib/services/item-writer";
import { MEASUREMENTS } from "@/lib/quote-math";

const s = (fd: FormData, k: string) => String(fd.get(k) ?? "");
const on = (fd: FormData, k: string) => fd.get(k) === "on" || fd.get(k) === "true";

/** "6.75" / "50%" → basis points (0–100%). */
function pct(fd: FormData, k: string, label: string): number {
  const raw = s(fd, k).replace(/[%\s]/g, "");
  if (!raw) return 0;
  if (!/^\d{1,3}(\.\d{0,3})?$/.test(raw) || Number(raw) > 100) throw new ValidationError(`${label} should be a percent from 0 to 100`);
  return Math.round(Number(raw) * 100);
}

function qty(fd: FormData): number {
  const raw = s(fd, "qty").replace(/,/g, "").trim() || "1";
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new ValidationError("Quantity isn't a number");
  return n;
}

function refresh(id?: string) {
  revalidatePath("/quotes");
  if (id) revalidatePath(`/quotes/${id}`);
}

async function run(id: string | undefined, fn: () => Promise<unknown>, ok = "Saved"): Promise<FormResult> {
  try {
    await fn();
  } catch (err) {
    return { error: message(err) };
  }
  refresh(id);
  return { ok };
}

export async function newQuoteAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  let id: string;
  try {
    const customerId = s(fd, "customerId") || undefined;
    id = (
      await Q.createQuote(user, companyId, {
        customerId,
        jobId: s(fd, "jobId") || undefined,
        title: s(fd, "title") || undefined,
        templateId: s(fd, "templateId") || undefined,
        newCustomer: customerId || !fd.has("newName") ? undefined : { name: s(fd, "newName"), phone: s(fd, "newPhone"), email: s(fd, "newEmail"), street: s(fd, "newStreet"), city: s(fd, "newCity"), state: s(fd, "newState"), zip: s(fd, "newZip") },
      })
    ).id;
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  redirect(`/quotes/${id}`);
}

export async function newJobQuoteAction(companyId: string, jobId: string) {
  const user = await requireOffice();
  let id: string;
  try {
    id = (await Q.createQuote(user, companyId, { jobId })).id;
  } catch (err) {
    return { error: message(err) };
  }
  redirect(`/quotes/${id}`);
}

export async function dealQuoteAction(dealId: string) {
  const user = await requireOffice();
  let id: string;
  try {
    id = (await Q.createDealQuote(user, dealId)).id;
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath(`/sales/${dealId}`);
  redirect(`/quotes/${id}`);
}

export async function quoteMetaAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () => Q.saveQuoteMeta(user, id, { displayName: s(fd, "displayName"), expiresOn: s(fd, "expiresOn"), salesperson: s(fd, "salesperson") }));
}

export async function quoteItemAction(id: string, itemId: string | null, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () =>
    Q.saveQuoteItem(user, id, itemId, {
      name: s(fd, "name"),
      description: s(fd, "description"),
      qty: qty(fd),
      unit: s(fd, "unit"),
      unitCents: signedDollars(fd, "price", "Price"),
      taxable: on(fd, "taxable"),
      optional: on(fd, "optional"),
      textOnly: on(fd, "textOnly"),
      packageId: s(fd, "packageId") || null,
      kind: s(fd, "kind") === "product" ? "product" : "service",
      measurements: measurements(fd),
      saveToCatalog: on(fd, "saveToCatalog"),
    }),
  );
}

export async function reorderQuoteItemsAction(id: string, ids: string[]) {
  const user = await requireOffice();
  return run(id, () => Q.reorderQuoteItems(user, id, ids.map(String)));
}
export async function itemFilesAction(id: string, itemId: string, fileIds: string[]) {
  const user = await requireOffice();
  return run(id, () => Q.setItemFiles(user, id, itemId, fileIds.map(String)));
}
export async function itemFileUploadAction(id: string, itemId: string, fd: FormData) {
  const user = await requireOffice();
  const f = fd.get("file");
  return run(id, async () => {
    if (!(f instanceof File) || !f.size) throw new ValidationError("Pick a file");
    await Q.addQuoteFile(user, id, { name: f.name, type: f.type, bytes: Buffer.from(await f.arrayBuffer()) }, { itemId });
  }, "Added");
}
/** "Write with AI" in the line dialogs (proposals and change orders): a suggestion, nothing saved. */
export async function writeItemAction(companyId: string, input: { name: string; notes: string }): Promise<{ error: string } | { name: string; description: string }> {
  const user = await requireOffice();
  try {
    return await writeLineItem(user, companyId, input);
  } catch (err) {
    return { error: message(err) };
  }
}

/** Length, width, height, rise, run from the item dialog (blank = not measured). */
function measurements(fd: FormData): Record<string, number> {
  const out: Record<string, number> = {};
  for (const k of Object.keys(MEASUREMENTS)) {
    const raw = s(fd, `m.${k}`).replace(/,/g, "").trim();
    if (!raw) continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < 0) throw new ValidationError(`${MEASUREMENTS[k as keyof typeof MEASUREMENTS]} isn't a number`);
    if (n > 0) out[k] = n;
  }
  return out;
}

export async function addMultipleItemsAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, async () => {
    const picks = fd.getAll("pick").map(String).map((catalogId) => {
      const raw = s(fd, `qty.${catalogId}`).replace(/,/g, "").trim() || "1";
      const n = Number(raw);
      if (!Number.isFinite(n)) throw new ValidationError("Quantity isn't a number");
      return { catalogId, qty: n };
    });
    await Q.addCatalogItems(user, id, { picks, packageId: s(fd, "packageId") || null, optional: on(fd, "optional") });
  });
}

export async function quoteAddressAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () =>
    s(fd, "street").trim()
      ? Q.setQuoteAddress(user, id, { street: s(fd, "street"), unit: s(fd, "unit"), city: s(fd, "city"), state: s(fd, "state"), zip: s(fd, "zip") })
      : Q.setQuoteAddress(user, id, { propertyId: s(fd, "propertyId") || null }),
  );
}

export async function deleteQuoteItemAction(id: string, itemId: string) {
  const user = await requireOffice();
  return run(id, () => Q.deleteQuoteItem(user, id, itemId));
}
export async function duplicateQuoteItemAction(id: string, itemId: string) {
  const user = await requireOffice();
  return run(id, () => Q.duplicateQuoteItem(user, id, itemId));
}
export async function moveQuoteItemAction(id: string, itemId: string, dir: "up" | "down") {
  const user = await requireOffice();
  return run(id, () => Q.moveQuoteItem(user, id, itemId, dir));
}
export async function itemPackageAction(id: string, itemId: string, packageId: string) {
  const user = await requireOffice();
  return run(id, () => Q.setItemPackage(user, id, itemId, packageId || null));
}

export async function quotePackageAction(id: string, packageId: string | null, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () =>
    Q.saveQuotePackage(user, id, packageId, {
      name: s(fd, "name"),
      description: s(fd, "description"),
      priceCents: s(fd, "price").trim() ? dollars(fd, "price", "Package price") : null,
      taxManual: on(fd, "taxManual"),
      hideNotIncluded: on(fd, "hideNotIncluded"),
    }),
  );
}
export async function recommendQuotePackageAction(id: string, packageId: string | null) {
  const user = await requireOffice();
  return run(id, () => Q.recommendQuotePackage(user, id, packageId));
}
export async function answerChangeRequestAction(id: string, requestId: string, action: "confirm" | "resolve", _prev?: FormResult, fd?: FormData): Promise<FormResult> {
  const user = await requireOffice();
  let mailed = true;
  const r = await run(id, async () => {
    const { notEmailed } = await Q.answerChangeRequest(user, requestId, { action, reply: fd ? s(fd, "reply") : "" });
    mailed = !notEmailed;
  });
  if (r?.error) return r;
  // The button that was pressed is gone once the request moves on, so the outcome travels in the address.
  redirect(`/quotes/${id}?answered=${action}&mailed=${mailed ? 1 : 0}`);
}
export async function deleteQuotePackageAction(id: string, packageId: string) {
  const user = await requireOffice();
  return run(id, () => Q.deleteQuotePackage(user, id, packageId));
}

export async function quoteDiscountAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () => {
    const saved = s(fd, "discountId");
    if (saved) return Q.setQuoteDiscount(user, id, { discountId: saved, discountLabel: s(fd, "discountLabel") });
    const percent = s(fd, "discountKind") === "percent";
    return Q.setQuoteDiscount(user, id, {
      discountCents: percent ? 0 : dollars(fd, "discount", "Discount"),
      discountBps: percent ? pct(fd, "discount", "The discount") : 0,
      discountLabel: s(fd, "discountLabel"),
    });
  });
}

export async function quoteTermsAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () => Q.setQuoteTerms(user, id, { terms: s(fd, "terms") }));
}
export async function resetQuoteTermsAction(id: string) {
  const user = await requireOffice();
  return run(id, () => Q.setQuoteTerms(user, id, { terms: null }));
}

export async function quoteSettingsAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, async () => {
    const labels = fd.getAll("milestoneLabel").map(String);
    const pcts = fd.getAll("milestonePct").map(String);
    const modes = fd.getAll("milestoneMode").map(String);
    const milestones = labels
      .map((label, i) => ({ label: label.trim(), raw: (pcts[i] ?? "").trim(), usd: modes[i] === "usd" }))
      .filter((m) => m.label || m.raw)
      .map((m) => {
        const f = new FormData();
        f.set("p", m.raw);
        const name = `"${m.label || "Payment"}"`;
        return m.usd ? { label: m.label, percentBps: 0, cents: dollars(f, "p", name) } : { label: m.label, percentBps: pct(f, "p", name), cents: null };
      });
    const usdDeposit = s(fd, "depositMode") === "usd";
    await Q.saveQuoteSettings(user, id, {
      depositBps: usdDeposit ? 0 : pct(fd, "deposit", "The deposit"),
      depositCents: usdDeposit ? dollars(fd, "deposit", "The deposit") : null,
      taxRateBps: pct(fd, "tax", "The tax rate"),
      milestones,
      flags: {
        showSchedule: on(fd, "showSchedule"),
        showSchedulePct: on(fd, "showSchedulePct"),
        quantityOnly: on(fd, "quantityOnly"),
        hideTotal: on(fd, "hideTotal"),
        hideTopDeposit: on(fd, "hideTopDeposit"),
        hideBottomDeposit: on(fd, "hideBottomDeposit"),
        allowReject: on(fd, "allowReject"),
        allowChanges: on(fd, "allowChanges"),
        countersign: on(fd, "countersign"),
      },
      countersignUserId: s(fd, "countersignUserId") || null,
      videoUrl: s(fd, "videoUrl"),
    });
  });
}

export async function quoteNotesAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () => Q.saveQuoteNotes(user, id, { clientNote: s(fd, "clientNote"), crewNote: s(fd, "crewNote"), companyNote: s(fd, "companyNote") }));
}

export async function quoteSectionAction(id: string, sectionId: string | null, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () => Q.saveQuoteSection(user, id, sectionId, { title: s(fd, "title"), body: s(fd, "body"), saveAsTemplate: on(fd, "saveAsTemplate") }));
}
export async function deleteQuoteSectionAction(id: string, sectionId: string) {
  const user = await requireOffice();
  return run(id, () => Q.deleteQuoteSection(user, id, sectionId));
}
export async function moveQuoteSectionAction(id: string, sectionId: string, dir: "up" | "down") {
  const user = await requireOffice();
  return run(id, () => Q.moveQuoteSection(user, id, sectionId, dir));
}

export async function quoteFileAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  const f = fd.get("file");
  return run(id, async () => {
    if (!(f instanceof File) || !f.size) throw new ValidationError("Pick a file");
    await Q.addQuoteFile(user, id, { name: f.name, type: f.type, bytes: Buffer.from(await f.arrayBuffer()) });
  }, "Added");
}
export async function quoteFileSharedAction(id: string, fileId: string, shared: boolean) {
  const user = await requireOffice();
  return run(id, () => Q.setQuoteFileShared(user, id, fileId, shared));
}
export async function deleteQuoteFileAction(id: string, fileId: string) {
  const user = await requireOffice();
  return run(id, () => Q.deleteQuoteFile(user, id, fileId));
}

export async function sendQuoteAction(id: string): Promise<{ error?: string; link?: string }> {
  const user = await requireOffice();
  try {
    const r = await Q.markQuoteSent(user, id);
    refresh(id);
    return { link: r.link };
  } catch (err) {
    return { error: message(err) };
  }
}
export async function textQuoteAction(id: string) {
  const user = await requireOffice();
  return run(id, () => Q.textQuote(user, id), "Texted");
}

export async function approveQuoteAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () => Q.approveWithoutSignature(user, id, { packageId: s(fd, "packageId") || null, optionIds: fd.getAll("optionIds").map(String), signerName: s(fd, "signerName"), note: s(fd, "note") }), "Approved");
}

export async function archiveQuoteAction(id: string) {
  const user = await requireOffice();
  return run(id, () => Q.archiveQuote(user, id));
}

export async function duplicateQuoteAction(id: string) {
  const user = await requireOffice();
  let copy: string;
  try {
    copy = (await Q.duplicateQuote(user, id)).id;
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  redirect(`/quotes/${copy}`);
}

export async function deleteQuoteAction(id: string) {
  const user = await requireOffice();
  try {
    await Q.deleteQuote(user, id);
  } catch (err) {
    return { error: message(err) };
  }
  refresh();
  redirect("/quotes");
}

export async function saveTemplateAction(id: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  return run(id, () => Q.saveAsTemplate(user, id, s(fd, "name")), "Template saved");
}

export async function templateAction(templateId: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  try {
    await Q.updateQuoteTemplate(user, templateId, { name: s(fd, "name"), active: on(fd, "active"), isDefault: on(fd, "isDefault") });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/quotes/templates");
  return { ok: "Saved" };
}
export async function deleteTemplateAction(templateId: string) {
  const user = await requireOffice();
  try {
    await Q.deleteQuoteTemplate(user, templateId);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/quotes/templates");
}
export async function deleteSectionTemplateAction(templateId: string) {
  const user = await requireOffice();
  try {
    await Q.deleteSectionTemplate(user, templateId);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/quotes/templates");
}

export async function catalogAction(companyId: string, itemId: string | null, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  try {
    await Q.saveCatalogItem(user, companyId, itemId, { name: s(fd, "name"), description: s(fd, "description"), unit: s(fd, "unit"), unitCents: dollars(fd, "price", "Price"), taxable: on(fd, "taxable"), active: itemId ? on(fd, "active") : true, kind: s(fd, "kind") === "product" ? "product" : "service", category: s(fd, "category"), sku: s(fd, "sku"), manufacturer: s(fd, "manufacturer") });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/quotes/products");
  return { ok: "Saved" };
}
export async function duplicateCatalogAction(companyId: string, itemId: string) {
  const user = await requireOffice();
  try {
    await duplicateCatalogItem(user, companyId, itemId);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/quotes/products");
}
export async function renameCategoryAction(companyId: string, from: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    await renameCategory(user, companyId, from, s(fd, "name"));
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/quotes/products");
  return { ok: "Saved" };
}
/** The ticked rows (`id`); a field left on "Don't change" stays as it is. */
export async function bulkCatalogAction(companyId: string, _prev: FormResult, fd: FormData): Promise<FormResult> {
  const user = await requireOffice();
  try {
    const pick = <T extends string>(k: string, all: readonly T[]) => (all.includes(s(fd, k) as T) ? (s(fd, k) as T) : "");
    const n = await bulkCatalog(user, companyId, fd.getAll("id").map(String), {
      kind: pick("setKind", ["product", "service"] as const),
      category: on(fd, "changeCategory") ? s(fd, "setCategory") : null,
      taxable: pick("setTaxable", ["yes", "no"] as const),
      status: pick("setStatus", ["active", "inactive"] as const),
    });
    revalidatePath("/quotes/products");
    return { ok: `${n} changed` };
  } catch (err) {
    return { error: message(err) };
  }
}
export async function deleteCatalogAction(companyId: string, itemId: string) {
  const user = await requireOffice();
  try {
    await Q.deleteCatalogItem(user, companyId, itemId);
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/quotes/products");
}

export async function proposalSettingsAction(companyId: string, _prev: FormResult, fd: FormData) {
  const user = await requireOffice();
  try {
    const days = Number(s(fd, "expiresDays") || "0");
    if (!Number.isInteger(days)) throw new ValidationError("Days until it expires should be a whole number");
    await Q.saveProposalSettings(user, companyId, { quoteTerms: s(fd, "terms"), quoteTaxBps: pct(fd, "tax", "The tax rate"), quoteDepositBps: pct(fd, "deposit", "The deposit"), quoteExpiresDays: days });
  } catch (err) {
    return { error: message(err) };
  }
  revalidatePath("/settings");
  return { ok: "Saved" };
}

export async function countersignQuoteAction(id: string) {
  const user = await requireOffice();
  return run(id, () => Q.countersignQuote(user, id), "Countersigned");
}
