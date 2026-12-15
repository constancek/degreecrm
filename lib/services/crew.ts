// Crew: 1099 subs and day laborers, as the office sees them. What the worker does from their private link is
// in onboarding.ts. Full SSNs and bank numbers: owner only, and every look is logged.

import { z } from "zod";
import { db } from "@/lib/db";
import { DEFAULT_AGREEMENT } from "@/lib/agreement";
import { DOC_LABEL, WORKER_KIND_LABEL } from "@/lib/crew-labels";
import { decrypt, randomToken } from "@/lib/crypto";
import { clientUrl } from "@/lib/env";
import { getBlobStore } from "@/lib/integrations/blob";
import { blockedReason, sendTextAs, textClientFor } from "./messaging";
import { normalizePhone } from "@/lib/phone";
import type { Prisma } from "@/generated/prisma/client";
import type { WorkerDocKind } from "@/generated/prisma/enums";
import { ForbiddenError, NotFoundError, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";
import { requireCompany } from "./companies";
import { removeWorkerFile, saveWorkerFile } from "./worker-files";

const INVITE_DAYS = 30;
const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);

export const logWorker = (workerId: string, actorName: string, action: string, detail = "") => db.workerLog.create({ data: { workerId, actorName, action, detail } });

const workerInput = z.object({
  kind: z.enum(["sub", "day_laborer", "employee"]),
  firstName: z.string().trim().min(1, "Enter their first name").max(80),
  lastName: z.string().trim().min(1, "Enter their last name").max(80),
  phone: z.string().transform((v, ctx) => {
    const p = normalizePhone(v);
    if (!p) ctx.addIssue({ code: "custom", message: "Enter a 10-digit mobile number" });
    return p ?? "";
  }),
  email: z.union([z.literal(""), z.string().trim().email("That email address doesn't look right")]),
  trade: z.string().trim().max(80),
  payType: z.enum(["day", "hourly", "job"]),
  payRateCents: z.number().int().min(0).max(100_000_000),
  companyIds: z.array(z.string()).min(1, "Pick at least one company"),
  notes: z.string().trim().max(5000),
  // Employees only: contractors type their own address in their paperwork.
  street: z.string().trim().max(200).optional(),
  city: z.string().trim().max(100).optional(),
  state: z.string().trim().max(30).optional(),
  zip: z.string().trim().max(15).optional(),
});
export type WorkerInput = z.input<typeof workerInput>;

async function checkInput(actor: Actor, raw: WorkerInput, id?: string) {
  const input = workerInput.parse(raw);
  if (input.kind === "employee" && input.payType === "job") throw new ValidationError("Employees are paid by the hour or day");
  input.companyIds = [...new Set(input.companyIds)];
  for (const c of input.companyIds) requireCompany(actor, c);
  if ((await db.company.count({ where: { id: { in: input.companyIds } } })) !== input.companyIds.length) throw new ValidationError("Pick a company");
  const dupe = await db.worker.findFirst({ where: { phone: input.phone, status: { not: "inactive" }, ...(id ? { id: { not: id } } : {}) } });
  if (dupe) throw new ValidationError(`${dupe.firstName} ${dupe.lastName} already has that phone number`);
  return input;
}

/** Everyone the office can see, or NotFound. */
async function findWorker(actor: Actor, id: string) {
  const w = await db.worker.findUnique({ where: { id } });
  if (!w || !w.companyIds.some((c) => canWorkIn(actor, c))) throw new NotFoundError("Crew member not found");
  return w;
}

export async function listCrew(actor: Actor, opts: { companyId: string; filter?: string; q?: string }) {
  requireCompany(actor, opts.companyId);
  const q = opts.q?.trim();
  const has = (s: string) => ({ contains: s, mode: "insensitive" as const });
  const status: Prisma.WorkerWhereInput["status"] =
    opts.filter === "waiting" ? { in: ["invited", "in_progress", "needs_changes"] } : opts.filter === "submitted" || opts.filter === "approved" || opts.filter === "inactive" ? opts.filter : { not: "inactive" };
  const digits = q?.replace(/\D/g, "") ?? "";
  return db.worker.findMany({
    where: {
      companyIds: { has: opts.companyId },
      status,
      // Every word has to match somewhere, so "sam rivera" works.
      ...(q ? { AND: q.split(/\s+/).map((t) => ({ OR: [{ firstName: has(t) }, { lastName: has(t) }, { businessName: has(t) }, { trade: has(t) }, ...(digits.length >= 4 ? [{ phone: { contains: digits } }] : [])] })) } : {}),
    },
    include: { documents: { where: { expiresOn: { not: null } }, select: { kind: true, expiresOn: true } } },
    orderBy: [{ lastName: "asc" }, { firstName: "asc" }],
    take: 500,
  });
}

export async function getCrewMember(actor: Actor, id: string) {
  const worker = await findWorker(actor, id);
  const [w9, payout, agreements, documents, log, companies, invite] = await Promise.all([
    db.workerW9.findUnique({ where: { workerId: id }, omit: { tinEnc: true } }),
    db.workerPayout.findUnique({ where: { workerId: id }, omit: { routingEnc: true, accountEnc: true } }),
    db.workerAgreement.findMany({ where: { workerId: id }, orderBy: { signedAt: "desc" }, omit: { textSnapshot: true } }),
    db.workerDocument.findMany({ where: { workerId: id }, orderBy: { createdAt: "desc" } }),
    db.workerLog.findMany({ where: { workerId: id }, orderBy: { createdAt: "desc" }, take: 50 }),
    db.company.findMany({ where: { id: { in: worker.companyIds } }, orderBy: { name: "asc" } }),
    activeInvite(id),
  ]);
  const required = worker.kind === "employee" ? [] : [
    { label: "Address", ok: Boolean(worker.street) },
    { label: "W-9", ok: Boolean(w9) },
    { label: "Photo ID", ok: documents.some((d) => d.kind === "id_front") },
    ...companies.map((c) => ({ label: `${c.shortName} agreement`, ok: agreements.some((a) => a.companyId === c.id && a.version === c.agreementVersion) })),
    { label: "How they get paid", ok: Boolean(payout) },
  ];
  return { worker, w9, payout, agreements, documents, log, companies, link: invite ? onboardLink(invite.token) : null, required };
}
export type CrewMember = Awaited<ReturnType<typeof getCrewMember>>;

// ---- Link -------------------------------------------------------------------------------

const onboardLink = (token: string) => `${clientUrl()}/onboard/${token}`;
const activeInvite = (workerId: string) => db.workerInvite.findFirst({ where: { workerId, revoked: false, expiresAt: { gt: new Date() } }, orderBy: { createdAt: "desc" } });

async function newInvite(workerId: string, companyId: string) {
  const [, invite] = await db.$transaction([
    db.workerInvite.updateMany({ where: { workerId, revoked: false }, data: { revoked: true } }),
    db.workerInvite.create({ data: { workerId, companyId, token: randomToken(), expiresAt: new Date(Date.now() + INVITE_DAYS * 86_400_000) } }),
  ]);
  return invite;
}

export type LinkResult = { link: string; sent: boolean; reason?: string };

/** Texts from that company's own number. Never throws for delivery problems: the office can copy the link instead. */
async function textWorker(actor: Actor, w: { id: string; phone: string }, invite: { id: string; companyId: string; token: string }, body: (company: string, link: string) => string): Promise<LinkResult> {
  const company = await db.company.findUniqueOrThrow({ where: { id: invite.companyId } });
  const link = onboardLink(invite.token);
  let reason = textClientFor(company) ? "" : `${company.shortName} has no texting number in Settings yet`;
  if (!reason) reason = blockedReason(company, "sms", w.phone) ?? "";
  if (!reason) {
    try {
      await sendTextAs(company, { to: w.phone, content: body(company.name, link) });
    } catch (e) {
      console.error("[crew text]", e);
      reason = "the text didn't go through";
    }
  }
  if (reason) {
    await logWorker(w.id, nameOf(actor), "Text not sent", reason);
    return { link, sent: false, reason };
  }
  await db.workerInvite.update({ where: { id: invite.id }, data: { lastSentAt: new Date(), sendCount: { increment: 1 } } });
  await logWorker(w.id, nameOf(actor), "Texted their link", `From ${company.name}`);
  return { link, sent: true };
}

const inviteText = (first: string) => (company: string, link: string) =>
  `Hi ${first}, this is ${company}. Before your first job we need your contractor paperwork (W-9, ID, agreement, how you want to be paid). It takes about 10 minutes on your phone: ${link}`;

export async function addWorker(actor: Actor, raw: WorkerInput, opts: { sendText: boolean }) {
  const input = await checkInput(actor, raw);
  // Employees are on payroll: no 1099 paperwork, so no link.
  const employee = input.kind === "employee";
  const worker = await db.worker.create({ data: { ...input, ...(employee ? { status: "approved", approvedAt: new Date(), approvedByName: nameOf(actor) } : {}) } });
  await logWorker(worker.id, nameOf(actor), "Added", WORKER_KIND_LABEL[worker.kind]);
  if (employee) return { worker, link: "", sent: false };
  const invite = await newInvite(worker.id, input.companyIds[0]!);
  const result: LinkResult = opts.sendText ? await textWorker(actor, worker, invite, inviteText(worker.firstName)) : { link: onboardLink(invite.token), sent: false };
  return { worker, ...result };
}

export async function updateWorker(actor: Actor, id: string, raw: WorkerInput) {
  const before = await findWorker(actor, id);
  // Employees have no paperwork or crew payments, so the two don't turn into each other.
  if ((before.kind === "employee") !== (raw.kind === "employee")) throw new ValidationError("To switch someone between employee and contractor, deactivate them and add them again");
  // Companies this person can't see stay as they were.
  const hidden = before.companyIds.filter((c) => !canWorkIn(actor, c));
  const input = await checkInput(actor, raw, id);
  await db.worker.update({ where: { id }, data: { ...input, companyIds: [...input.companyIds, ...hidden] } });
  await logWorker(id, nameOf(actor), "Edited details");
}

/** Fresh link (the old one stops working), texted unless told otherwise. */
export async function sendNewLink(actor: Actor, id: string, opts: { sendText: boolean }): Promise<LinkResult> {
  const w = await findWorker(actor, id);
  if (w.status === "inactive") throw new ValidationError("Reactivate them first");
  if (w.kind === "employee") throw new ValidationError("Employees don't fill in contractor paperwork");
  const invite = await newInvite(id, w.companyIds.find((c) => canWorkIn(actor, c))!);
  if (opts.sendText) return textWorker(actor, w, invite, inviteText(w.firstName));
  await logWorker(id, nameOf(actor), "Made a new link");
  return { link: onboardLink(invite.token), sent: false };
}

// ---- Review -----------------------------------------------------------------------------

export async function approveWorker(actor: Actor, id: string) {
  const { worker, required } = await getCrewMember(actor, id);
  if (worker.status === "inactive") throw new ValidationError("Reactivate them first");
  const missing = required.filter((r) => !r.ok).map((r) => r.label);
  if (missing.length) throw new ValidationError(`Still missing: ${missing.join(", ")}`);
  await db.worker.update({ where: { id }, data: { status: "approved", approvedAt: new Date(), approvedByName: nameOf(actor), reviewNote: "" } });
  await logWorker(id, nameOf(actor), "Approved");
}

export async function askForChanges(actor: Actor, id: string, rawNote: string, opts: { sendText: boolean }): Promise<LinkResult | null> {
  const w = await findWorker(actor, id);
  const note = rawNote.trim();
  if (!note) throw new ValidationError("Say what needs fixing");
  if (w.kind === "employee") throw new ValidationError("Employees don't fill in contractor paperwork");
  if (note.length > 600) throw new ValidationError("Keep the note under 600 characters");
  if (w.status === "inactive") throw new ValidationError("Reactivate them first");
  await db.worker.update({ where: { id }, data: { status: "needs_changes", reviewNote: note } });
  await logWorker(id, nameOf(actor), "Asked for changes", note);
  if (!opts.sendText) return null;
  const invite = (await activeInvite(id)) ?? (await newInvite(id, w.companyIds.find((c) => canWorkIn(actor, c))!));
  return textWorker(actor, w, invite, (company, link) => `Hi ${w.firstName}, ${company} here. One thing to fix on your paperwork: ${note} ${link}`);
}

export async function setWorkerActive(actor: Actor, id: string, active: boolean) {
  const w = await findWorker(actor, id);
  if (!active) {
    await db.$transaction([db.worker.update({ where: { id }, data: { status: "inactive" } }), db.workerInvite.updateMany({ where: { workerId: id }, data: { revoked: true } })]);
  } else if (w.status === "inactive") {
    await checkInput(actor, { ...w, companyIds: w.companyIds.filter((c) => canWorkIn(actor, c)) }, id); // someone else may have the number now
    await db.worker.update({ where: { id }, data: { status: w.approvedAt ? "approved" : w.submittedAt ? "submitted" : "invited" } });
  }
  await logWorker(id, nameOf(actor), active ? "Reactivated" : "Deactivated");
}

// ---- Files and private numbers --------------------------------------------------------------

export async function addWorkerFile(actor: Actor, id: string, kind: WorkerDocKind, form: FormData) {
  await findWorker(actor, id);
  await saveWorkerFile(id, kind, form, { fromWorker: false, name: nameOf(actor) });
  await logWorker(id, nameOf(actor), "Added file", DOC_LABEL[kind]);
}

async function findFile(actor: Actor, docId: string) {
  const doc = await db.workerDocument.findUnique({ where: { id: docId }, include: { worker: { select: { companyIds: true } } } });
  if (!doc || !doc.worker.companyIds.some((c) => canWorkIn(actor, c))) throw new NotFoundError("File not found");
  return doc;
}

export async function readWorkerFile(actor: Actor, docId: string) {
  const doc = await findFile(actor, docId);
  const file = await getBlobStore().get(doc.blobPath);
  if (!file) throw new NotFoundError("File not found");
  return { body: file.body, mime: doc.mime, filename: doc.filename };
}

export async function deleteWorkerFile(actor: Actor, docId: string) {
  const doc = await findFile(actor, docId);
  await removeWorkerFile(doc);
  await logWorker(doc.workerId, nameOf(actor), "Deleted file", `${DOC_LABEL[doc.kind]}: ${doc.filename}`);
  return doc.workerId;
}

export async function getAgreement(actor: Actor, workerId: string, agreementId: string) {
  const worker = await findWorker(actor, workerId);
  const a = await db.workerAgreement.findFirst({ where: { id: agreementId, workerId }, include: { company: true } });
  if (!a) throw new NotFoundError("Agreement not found");
  return { ...a, worker };
}

const ownerOnly = (actor: Actor) => {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can see this number");
};
export const formatTin = (type: string, t: string) => (type === "ssn" ? `${t.slice(0, 3)}-${t.slice(3, 5)}-${t.slice(5)}` : `${t.slice(0, 2)}-${t.slice(2)}`);

export async function revealTin(actor: Actor, id: string, why = "Viewed full") {
  ownerOnly(actor);
  await findWorker(actor, id);
  const w9 = await db.workerW9.findUnique({ where: { workerId: id } });
  if (!w9) throw new NotFoundError("No W-9 on file");
  await logWorker(id, nameOf(actor), `${why} ${w9.tinType.toUpperCase()}`);
  const { tinEnc, ...rest } = w9;
  return { ...rest, tin: formatTin(w9.tinType, decrypt(tinEnc)) };
}

export async function revealBank(actor: Actor, id: string) {
  ownerOnly(actor);
  await findWorker(actor, id);
  const p = await db.workerPayout.findUnique({ where: { workerId: id } });
  if (!p?.accountEnc) throw new NotFoundError("No bank account on file");
  await logWorker(id, nameOf(actor), "Viewed bank account numbers");
  return { routing: decrypt(p.routingEnc), account: decrypt(p.accountEnc) };
}

// ---- Company settings for crew -------------------------------------------------------------------

export const agreementOf = (c: { agreementText: string }) => c.agreementText || DEFAULT_AGREEMENT;

export async function saveCrewSettings(actor: Actor, companyId: string, raw: { legalName: string; phone: string; textFrom: string; agreementText: string }) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change settings");
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company) throw new NotFoundError("Company not found");
  const textFrom = raw.textFrom.trim() ? normalizePhone(raw.textFrom) : "";
  const phone = raw.phone.trim() ? normalizePhone(raw.phone) : "";
  if (textFrom === null) throw new ValidationError("The texting number isn't a US phone number");
  if (phone === null) throw new ValidationError("The office phone isn't a US phone number");
  const text = raw.agreementText.replace(/\r\n/g, "\n").trim();
  if (text.length < 200) throw new ValidationError("The agreement looks too short");
  if (text.length > 50_000) throw new ValidationError("The agreement is too long");
  const changed = text !== agreementOf(company).trim();
  await db.company.update({
    where: { id: companyId },
    data: { legalName: raw.legalName.trim().slice(0, 200), phone, textFrom, ...(changed ? { agreementText: text, agreementVersion: { increment: 1 } } : {}) },
  });
  return { newVersion: changed };
}
