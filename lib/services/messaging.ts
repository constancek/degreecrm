// Every email or text a company sends to a customer or crew member goes through here. In test mode (Bulldog until the
// owner switches it live) a message goes out only to the company's own test addresses and numbers; anything else is
// refused with a clear reason, so nothing reaches a real customer by accident.

import { z } from "zod";
import { db } from "@/lib/db";
import { getEmailClient } from "@/lib/integrations/email";
import { getQuoClientFrom } from "@/lib/integrations/quo";
import { TEMPLATES, TEMPLATE_KEYS, type TemplateKey } from "@/lib/message-templates";
import { normalizePhone } from "@/lib/phone";
import { ValidationError, isOwner, type Actor, ForbiddenError } from "./actor";
import { requireCompany } from "./companies";

type CompanyLike = { id: string; kind: string; shortName: string; name: string; sendMode: string; testEmails: string[]; testPhones: string[]; emailFrom: string; replyEmail: string; textFrom: string };

const loadCompany = (id: string) => db.company.findUniqueOrThrow({ where: { id } });
const lowerEmail = (e: string) => e.trim().toLowerCase();

/** Why this company may not send to this address right now, or null when it may. */
export function blockedReason(c: Pick<CompanyLike, "shortName" | "sendMode" | "testEmails" | "testPhones">, channel: "email" | "sms", to: string): string | null {
  if (c.sendMode === "live") return null;
  if (channel === "email") {
    if (c.testEmails.map(lowerEmail).includes(lowerEmail(to))) return null;
    return `${c.shortName} is in test mode: emails only go to its test addresses (Settings -> Email and texting). ${to} isn't one.`;
  }
  const phone = normalizePhone(to);
  if (phone && c.testPhones.includes(phone)) return null;
  return `${c.shortName} is in test mode: texts only go to its test numbers (Settings -> Email and texting). ${to} isn't one.`;
}

/** The texting client for a company, or null when it has no number. Degree falls back to the main Quo inbox. */
export function textClientFor(c: Pick<CompanyLike, "kind" | "textFrom">) {
  return getQuoClientFrom(c.textFrom || (c.kind === "service" ? process.env.QUO_INBOX_ID : ""));
}

/** Whether customer email can go out for this company at all (a sender is set and email is configured). */
export function emailReady(c: Pick<CompanyLike, "kind" | "emailFrom">): string | null {
  if (!getEmailClient()) return "Email isn't set up on this server yet";
  if (c.kind === "remodel" && !c.emailFrom) return "No email sender yet (Settings -> Email and texting)";
  return null;
}

/** Sends one text as the company. Throws ValidationError with a plain reason when it can't. */
export async function sendTextAs(companyId: string | CompanyLike, input: { to: string; content: string }) {
  const c = typeof companyId === "string" ? await loadCompany(companyId) : companyId;
  const blocked = blockedReason(c, "sms", input.to);
  if (blocked) throw new ValidationError(blocked);
  const quo = textClientFor(c);
  if (!quo) throw new ValidationError(`${c.shortName} has no texting number in Settings yet`);
  return quo.sendText(input);
}

/** Sends one email as the company (its sender, its reply-to). Throws ValidationError with a plain reason when it can't. */
export async function sendEmailAs(companyId: string | CompanyLike, input: { to: string; cc?: string[]; bcc?: string[]; subject: string; text: string; html?: string; attachments?: { filename: string; content: Buffer }[] }) {
  const c = typeof companyId === "string" ? await loadCompany(companyId) : companyId;
  for (const to of [input.to, ...(input.cc ?? []), ...(input.bcc ?? [])]) {
    const blocked = blockedReason(c, "email", to);
    if (blocked) throw new ValidationError(blocked);
  }
  const notReady = emailReady(c);
  if (notReady) throw new ValidationError(notReady);
  return getEmailClient()!.send({ ...input, from: c.emailFrom || undefined, replyTo: c.replyEmail || undefined });
}

// ---------- settings ----------

export async function emailSettings(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const c = await loadCompany(companyId);
  return { sendMode: c.sendMode as "test" | "live", testEmails: c.testEmails, testPhones: c.testPhones, emailFrom: c.emailFrom, replyEmail: c.replyEmail, bccOnReceipt: c.bccOnReceipt, textFrom: c.textFrom, emailProblem: emailReady(c) };
}

const emailList = (label: string) =>
  z
    .string()
    .max(2000)
    .transform((s) => [...new Set(s.split(/[\s,;]+/).map(lowerEmail).filter(Boolean))])
    .pipe(z.array(z.string().email(`${label}: one of the addresses isn't an email`)).max(20, `${label}: up to 20`));

const settingsInput = z.object({
  testEmails: emailList("Test emails"),
  testPhones: z.string().max(2000),
  emailFrom: z
    .string()
    .trim()
    .max(200)
    .refine((v) => !v || /^[^<>]*<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>$|^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(v), 'Sender: an address, or Name <address>'),
  replyEmail: z.union([z.literal(""), z.string().trim().email("Reply email isn't an email")]),
  bccOnReceipt: z.union([z.literal(""), z.string().trim().email("BCC email isn't an email")]),
});

/** Owner: test addresses, sender, reply-to and receipt BCC. Switching live is separate (`setSendMode`). */
export async function saveEmailSettings(actor: Actor, companyId: string, raw: z.input<typeof settingsInput>) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner changes this");
  requireCompany(actor, companyId);
  const input = settingsInput.parse(raw);
  const phones: string[] = [];
  for (const p of input.testPhones.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean)) {
    const n = normalizePhone(p);
    if (!n) throw new ValidationError(`Test numbers: ${p} isn't a US phone number`);
    if (!phones.includes(n)) phones.push(n);
  }
  if (phones.length > 20) throw new ValidationError("Test numbers: up to 20");
  await db.company.update({ where: { id: companyId }, data: { testEmails: input.testEmails, testPhones: phones, emailFrom: input.emailFrom, replyEmail: input.replyEmail.toLowerCase(), bccOnReceipt: input.bccOnReceipt.toLowerCase() } });
}

/** Owner: test mode on or off. Going live means customers get the emails and texts. */
export async function setSendMode(actor: Actor, companyId: string, mode: "test" | "live") {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner changes this");
  requireCompany(actor, companyId);
  if (mode !== "test" && mode !== "live") throw new ValidationError("Pick test or live");
  await db.company.update({ where: { id: companyId }, data: { sendMode: mode } });
}

// ---------- templates ----------

/** A company's wording for one template: its own edit, else the default. */
export async function templateFor(companyId: string, key: TemplateKey) {
  const row = await db.messageTemplate.findUnique({ where: { companyId_key: { companyId, key } } });
  const def = TEMPLATES[key];
  return { key, subject: row ? row.subject : def.subject, body: row ? row.body : def.body, edited: Boolean(row) };
}

export async function listTemplates(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const rows = await db.messageTemplate.findMany({ where: { companyId } });
  return TEMPLATE_KEYS.map((key) => {
    const row = rows.find((r) => r.key === key);
    const def = TEMPLATES[key];
    return { key, label: def.label, channel: def.channel, keywords: [...def.keywords], subject: row ? row.subject : def.subject, body: row ? row.body : def.body, edited: Boolean(row) };
  });
}

export async function saveTemplate(actor: Actor, companyId: string, key: string, raw: { subject: string; body: string }) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner edits templates");
  requireCompany(actor, companyId);
  if (!(TEMPLATE_KEYS as string[]).includes(key)) throw new ValidationError("Unknown template");
  const def = TEMPLATES[key as TemplateKey];
  const input = z
    .object({ subject: z.string().trim().max(200), body: z.string().trim().min(1, "Write the message").max(def.channel === "sms" ? 1600 : 20_000, def.channel === "sms" ? "Texts can be up to 1,600 characters" : "Too long") })
    .parse(raw);
  if (def.channel === "email" && !input.subject) throw new ValidationError("Give the email a subject");
  await db.messageTemplate.upsert({ where: { companyId_key: { companyId, key } }, create: { companyId, key, subject: def.channel === "email" ? input.subject : "", body: input.body }, update: { subject: def.channel === "email" ? input.subject : "", body: input.body } });
}

/** Back to the default wording. */
export async function restoreTemplate(actor: Actor, companyId: string, key: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner edits templates");
  requireCompany(actor, companyId);
  await db.messageTemplate.deleteMany({ where: { companyId, key } });
}
