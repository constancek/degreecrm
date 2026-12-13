// The worker's side of crew paperwork. Public by private link, so every call starts from loadInvite(token), and
// nothing here ever returns a full SSN, EIN or bank number.

import { z } from "zod";
import { db } from "@/lib/db";
import { SAFETY_ACK, fillAgreement } from "@/lib/agreement";
import { DOC_LABEL, PAYOUT_LABEL, type DocInfo } from "@/lib/crew-labels";
import { encrypt } from "@/lib/crypto";
import { normalizePhone } from "@/lib/phone";
import { TAX_CLASSES, US_STATES, validateTin } from "@/lib/w9";
import type { Worker } from "@/generated/prisma/client";
import type { WorkerDocKind } from "@/generated/prisma/enums";
import { NotFoundError, ValidationError } from "./actor";
import { agreementOf, logWorker } from "./crew";
import { removeWorkerFile, saveWorkerFile } from "./worker-files";

/** A validation problem tied to one box on the form. */
export class FieldError extends ValidationError {
  constructor(
    message: string,
    readonly field?: string,
  ) {
    super(message);
  }
}

export async function loadInvite(token: string) {
  if (token.length < 20 || token.length > 100) return null;
  const invite = await db.workerInvite.findUnique({ where: { token }, include: { worker: true } });
  if (!invite || invite.revoked || invite.expiresAt < new Date() || invite.worker.status === "inactive") return null;
  return invite;
}

export async function markOpened(inviteId: string) {
  await db.workerInvite.updateMany({ where: { id: inviteId, openedAt: null }, data: { openedAt: new Date() } });
}

export async function onboardingState(w: Worker) {
  const [companies, w9, payout, agreements, docs] = await Promise.all([
    db.company.findMany({ where: { id: { in: w.companyIds } }, orderBy: { name: "asc" } }),
    db.workerW9.findUnique({ where: { workerId: w.id }, omit: { tinEnc: true, signedIp: true, userAgent: true } }),
    db.workerPayout.findUnique({ where: { workerId: w.id }, omit: { routingEnc: true, accountEnc: true } }),
    db.workerAgreement.findMany({ where: { workerId: w.id }, orderBy: { signedAt: "desc" } }),
    db.workerDocument.findMany({ where: { workerId: w.id }, orderBy: { createdAt: "desc" } }),
  ]);
  const date = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", dateStyle: "long" }).format(new Date());
  return {
    worker: {
      firstName: w.firstName, lastName: w.lastName, businessName: w.businessName, email: w.email, phone: w.phone, status: w.status, reviewNote: w.reviewNote,
      street: w.street, city: w.city, state: w.state, zip: w.zip, emergencyName: w.emergencyName, emergencyPhone: w.emergencyPhone,
    },
    companies: companies.map((c) => {
      const signed = agreements.find((a) => a.companyId === c.id && a.version === c.agreementVersion);
      return {
        id: c.id,
        name: c.name,
        version: c.agreementVersion,
        text: fillAgreement(agreementOf(c), { company: c.legalName || c.name, contractor: `${w.firstName} ${w.lastName}`, business: w.businessName, date }),
        signed: signed ? { at: signed.signedAt.toISOString(), name: signed.signatureName } : null,
      };
    }),
    w9: w9 && {
      legalName: w9.legalName, businessName: w9.businessName, taxClass: w9.taxClass, llcClass: w9.llcClass, otherClass: w9.otherClass, exemptPayeeCode: w9.exemptPayeeCode, fatcaCode: w9.fatcaCode,
      street: w9.street, city: w9.city, state: w9.state, zip: w9.zip, tinType: w9.tinType, tinLast4: w9.tinLast4, backupWithholding: w9.backupWithholding, signedAt: w9.signedAt.toISOString(),
    },
    payment: payout && { method: payout.method, handle: payout.handle, mailAddress: payout.mailAddress, bankName: payout.bankName, accountType: payout.accountType, accountLast4: payout.accountLast4 },
    // Files the office added stay out of the worker's view.
    docs: docs.filter((d) => d.fromWorker).map((d) => ({ id: d.id, kind: d.kind, filename: d.filename, expiresOn: d.expiresOn, info: d.info as DocInfo })),
    officeHasId: docs.some((d) => d.kind === "id_front"),
  };
}
export type OnboardingState = Awaited<ReturnType<typeof onboardingState>>;

// ---- Steps ----------------------------------------------------------------------------------

const str = (max = 200) => z.string().trim().max(max, "That's too long");
const req = (max = 200) => str(max).min(1, "This can't be blank");
const zip = z.string().trim().regex(/^\d{5}(-\d{4})?$/, "ZIP must be 5 digits");
const state = z.string().trim().toUpperCase().refine((s) => US_STATES.includes(s), "Pick a state");

const about = z.object({
  firstName: req(80), lastName: req(80), businessName: str(120),
  email: z.union([z.literal(""), z.string().trim().email("Check the email")]),
  street: req(160), city: req(80), state, zip,
  emergencyName: str(120), emergencyPhone: str(40),
});
const w9Input = z.object({
  legalName: req(160), businessName: str(160),
  taxClass: z.enum(TAX_CLASSES.map((t) => t.value) as [string, ...string[]]),
  llcClass: z.enum(["", "C", "S", "P"]), otherClass: str(80), exemptPayeeCode: str(4), fatcaCode: str(4),
  street: req(160), city: req(80), state, zip,
  tinType: z.enum(["ssn", "ein"]), tin: str(20),
  backupWithholding: z.boolean(),
  certify: z.literal(true, { message: "Check the box to certify" }),
  signatureName: req(160),
});
const agreement = z.object({ companyId: req(40), version: z.number().int(), safetyAck: z.literal(true, { message: "Check the safety box" }), signatureName: req(160) });
const payment = z.object({
  method: z.enum(["zelle", "cashapp", "check", "cash", "direct_deposit"]),
  handle: str(120), mailAddress: str(300), bankName: str(120),
  accountType: z.enum(["", "checking", "savings"]), routing: str(20), account: str(30),
});

function parse<T extends z.ZodType>(schema: T, data: unknown): z.output<T> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  throw new FieldError(r.error.issues[0]!.message, r.error.issues[0]!.path[0]?.toString());
}
const sameName = (a: string, b: string) => {
  const n = (s: string) => s.normalize("NFD").toLowerCase().replace(/[^\p{L}]/gu, "");
  return n(a) === n(b);
};
/** ABA routing number checksum. */
export function validRouting(r: string) {
  if (!/^\d{9}$/.test(r) || r === "000000000") return false;
  const d = [...r].map(Number);
  return (3 * (d[0]! + d[3]! + d[6]!) + 7 * (d[1]! + d[4]! + d[7]!) + (d[2]! + d[5]! + d[8]!)) % 10 === 0;
}

export async function saveStep(token: string, step: string, data: unknown, meta: { ip: string | null; userAgent: string | null }): Promise<OnboardingState> {
  const invite = await loadInvite(token);
  if (!invite) throw new NotFoundError("This link has expired. Ask the office for a new one.");
  const w = invite.worker;
  const who = `${w.firstName} ${w.lastName} (from their link)`;
  const signed = { signedIp: meta.ip ?? "", userAgent: (meta.userAgent ?? "").slice(0, 300) };
  if (w.status === "approved") throw new ValidationError("Your paperwork is approved. Call the office to change it.");

  if (step === "about") {
    const d = parse(about, data);
    const emergencyPhone = d.emergencyPhone ? normalizePhone(d.emergencyPhone) : "";
    if (emergencyPhone === null) throw new FieldError("Their phone needs 10 digits", "emergencyPhone");
    await db.worker.update({ where: { id: w.id }, data: { ...d, emergencyPhone } });
  } else if (step === "w9") {
    const { tin, ...parsed } = parse(w9Input, data);
    const d = { ...parsed, certify: undefined };
    if (d.taxClass === "llc" && !d.llcClass) throw new FieldError("Pick how your LLC is taxed", "llcClass");
    if (d.taxClass !== "llc") d.llcClass = "";
    if (!sameName(d.signatureName, d.legalName)) throw new FieldError("Type your name exactly as on line 1 to sign", "signatureName");
    const old = await db.workerW9.findUnique({ where: { workerId: w.id } });
    let secret = old?.tinType === d.tinType ? { tinEnc: old.tinEnc, tinLast4: old.tinLast4 } : null;
    if (tin) {
      const problem = validateTin(d.tinType, tin);
      if (problem) throw new FieldError(problem, "tin");
      const digits = tin.replace(/\D/g, "");
      secret = { tinEnc: encrypt(digits), tinLast4: digits.slice(-4) };
    }
    if (!secret) throw new FieldError(`Enter your ${d.tinType === "ssn" ? "SSN" : "EIN"}`, "tin");
    const row = { ...d, ...secret, ...signed, signedAt: new Date() };
    await db.workerW9.upsert({ where: { workerId: w.id }, create: { workerId: w.id, ...row }, update: row });
    if (d.businessName && !w.businessName) await db.worker.update({ where: { id: w.id }, data: { businessName: d.businessName } });
    await logWorker(w.id, who, "Signed W-9", `${d.tinType.toUpperCase()} ending ${secret.tinLast4}${d.backupWithholding ? ", subject to backup withholding" : ""}`);
  } else if (step === "agreement") {
    const d = parse(agreement, data);
    const c = (await onboardingState(w)).companies.find((x) => x.id === d.companyId);
    if (!c) throw new ValidationError("That company isn't on your paperwork");
    if (c.version !== d.version) throw new ValidationError("The agreement was just updated. Reload the page to read the new version.");
    if (!sameName(d.signatureName, `${w.firstName} ${w.lastName}`)) throw new FieldError(`Type your full name (${w.firstName} ${w.lastName}) to sign`, "signatureName");
    await db.workerAgreement.create({ data: { workerId: w.id, companyId: c.id, version: c.version, textSnapshot: `${c.text}\n\n[Safety acknowledgment] ${SAFETY_ACK}`, signatureName: d.signatureName, ...signed } });
    await logWorker(w.id, who, "Signed agreement", `${c.name}, version ${c.version}`);
  } else if (step === "payment") {
    const d = parse(payment, data);
    const row = { method: d.method, handle: "", mailAddress: "", bankName: "", accountType: "", routingEnc: "", accountEnc: "", accountLast4: "" };
    if (d.method === "zelle" || d.method === "cashapp") {
      if (!d.handle) throw new FieldError(d.method === "zelle" ? "Enter your Zelle phone or email" : "Enter your $Cashtag", "handle");
      row.handle = d.handle;
    } else if (d.method === "check") {
      if (!d.mailAddress) throw new FieldError("Where should checks go? (or type “pick up”)", "mailAddress");
      row.mailAddress = d.mailAddress;
    } else if (d.method === "direct_deposit") {
      const old = await db.workerPayout.findUnique({ where: { workerId: w.id } });
      const routing = d.routing.replace(/\D/g, "");
      const account = d.account.replace(/\D/g, "");
      if (!d.accountType) throw new FieldError("Checking or savings?", "accountType");
      Object.assign(row, { bankName: d.bankName, accountType: d.accountType });
      if (routing || account || !old?.accountEnc) {
        if (!validRouting(routing)) throw new FieldError("That routing number isn't valid (9 digits, bottom-left of a check)", "routing");
        if (account.length < 4 || account.length > 17) throw new FieldError("Check the account number", "account");
        Object.assign(row, { routingEnc: encrypt(routing), accountEnc: encrypt(account), accountLast4: account.slice(-4) });
      } else Object.assign(row, { routingEnc: old.routingEnc, accountEnc: old.accountEnc, accountLast4: old.accountLast4 });
    }
    await db.workerPayout.upsert({ where: { workerId: w.id }, create: { workerId: w.id, ...row }, update: row });
    await logWorker(w.id, who, "Set how they get paid", PAYOUT_LABEL[d.method] + (row.accountLast4 ? ` ending ${row.accountLast4}` : row.handle ? ` ${row.handle}` : ""));
  } else if (step === "submit") {
    const s = await onboardingState(w);
    const missing = [
      !w.street && "your address",
      !s.w9 && "the W-9",
      !s.officeHasId && "a photo of your ID",
      ...s.companies.map((c) => !c.signed && `the ${c.name} agreement`),
      !s.payment && "how you want to be paid",
    ].filter(Boolean);
    if (missing.length) throw new ValidationError(`Still need ${missing.join(", ")}.`);
    await db.worker.update({ where: { id: w.id }, data: { status: "submitted", submittedAt: new Date() } });
    await logWorker(w.id, who, w.status === "needs_changes" ? "Sent it again" : "Sent their paperwork");
  } else throw new ValidationError("Unknown step");

  return afterChange(w.id);
}

/** The first thing they save moves them from invited to filling it out. */
async function afterChange(workerId: string) {
  await db.worker.updateMany({ where: { id: workerId, status: "invited" }, data: { status: "in_progress" } });
  return onboardingState(await db.worker.findUniqueOrThrow({ where: { id: workerId } }));
}

const WORKER_KINDS: string[] = ["id_front", "id_back", "coi", "wc_cert", "wc_exemption", "license"] satisfies WorkerDocKind[];

export async function uploadFromWorker(token: string, form: FormData) {
  const invite = await loadInvite(token);
  if (!invite) throw new NotFoundError("This link has expired. Ask the office for a new one.");
  const w = invite.worker;
  const kind = String(form.get("kind") ?? "");
  if (!WORKER_KINDS.includes(kind)) throw new ValidationError("Unknown document type");
  // Once approved, only renewals (insurance, license) can come in.
  if (w.status === "approved" && kind.startsWith("id_")) throw new ValidationError("Your ID is already approved. Call the office to change it.");
  await saveWorkerFile(w.id, kind as WorkerDocKind, form, { fromWorker: true, name: `${w.firstName} ${w.lastName}` });
  await logWorker(w.id, `${w.firstName} ${w.lastName} (from their link)`, "Uploaded", DOC_LABEL[kind as WorkerDocKind]);
  return afterChange(w.id);
}

export async function removeFromWorker(token: string, docId: string) {
  const invite = await loadInvite(token);
  if (!invite) throw new NotFoundError("This link has expired. Ask the office for a new one.");
  const w = invite.worker;
  const doc = await db.workerDocument.findFirst({ where: { id: docId, workerId: w.id, fromWorker: true } });
  if (!doc) throw new NotFoundError("File not found");
  if (w.status === "approved") throw new ValidationError("Approved files can't be removed. Upload the new one and it replaces the old.");
  await removeWorkerFile(doc);
  await logWorker(w.id, `${w.firstName} ${w.lastName} (from their link)`, "Removed upload", DOC_LABEL[doc.kind]);
  return afterChange(w.id);
}
