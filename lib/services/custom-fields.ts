// Custom fields: the owner adds fields per company to customers, jobs, Degree leads and Bulldog deals; the office fills
// them in on the record. Values are text in the record's `customFields` JSON, keyed by field id, checked by kind.

import { z } from "zod";
import { db } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { ForbiddenError, NotFoundError, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";
import { listCompanies, requireCompany } from "./companies";
import { getCustomer } from "./customers";
import { getDeal } from "./deals";
import { getJob } from "./jobs";
import { getLead } from "./leads";
import { getRemodelJob } from "./remodel-jobs";

export const FIELD_RECORDS = ["customer", "job", "lead", "deal"] as const;
export type FieldRecord = (typeof FIELD_RECORDS)[number];
export const FIELD_KINDS = ["text", "number", "date", "yesno", "choice"] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];
export const RECORD_LABEL: Record<FieldRecord, string> = { customer: "Customers", job: "Jobs", lead: "Leads", deal: "Deals" };
export const KIND_LABEL: Record<FieldKind, string> = { text: "Text", number: "Number", date: "Date", yesno: "Yes or no", choice: "Pick from a list" };

/** Which records a company has: Degree works from leads, Bulldog from deals. */
export const recordsFor = (kind: "service" | "remodel"): FieldRecord[] => (kind === "service" ? ["customer", "job", "lead"] : ["customer", "job", "deal"]);

const fieldInput = z.object({
  record: z.enum(FIELD_RECORDS),
  label: z.string().trim().min(1, "Give the field a name").max(60, "Keep the name under 60 characters"),
  kind: z.enum(FIELD_KINDS),
  options: z.array(z.string().trim().min(1).max(60)).max(50, "Up to 50 choices"),
});

function ownerOf(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change custom fields");
}

export async function listCustomFields(actor: Actor, companyId: string, opts: { includeInactive?: boolean } = {}) {
  requireCompany(actor, companyId);
  return db.customField.findMany({ where: { companyId, ...(opts.includeInactive ? {} : { active: true }) }, orderBy: [{ record: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }] });
}

/** Adds (no id) or edits a field. The kind can't change once there's a field, so saved values keep meaning the same. */
export async function saveCustomField(actor: Actor, companyId: string, id: string | null, raw: { record: string; label: string; kind: string; optionsText?: string }) {
  ownerOf(actor, companyId);
  const options = (raw.optionsText ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const input = fieldInput.parse({ record: raw.record, label: raw.label, kind: raw.kind, options: [...new Set(options)] });
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  if (!recordsFor(company.kind).includes(input.record)) throw new ValidationError(`${company.shortName} doesn't have ${RECORD_LABEL[input.record].toLowerCase()}`);
  if (input.kind === "choice" && input.options.length < 2) throw new ValidationError("Add at least two choices, one per line");
  const clash = await db.customField.findFirst({ where: { companyId, record: input.record, label: { equals: input.label, mode: "insensitive" }, ...(id ? { id: { not: id } } : {}) } });
  if (clash) throw new ValidationError(`There is already a field called ${clash.label}`);
  const data = { label: input.label, options: input.kind === "choice" ? input.options : [] };
  if (!id) {
    const last = await db.customField.aggregate({ where: { companyId, record: input.record }, _max: { sortOrder: true } });
    return db.customField.create({ data: { companyId, record: input.record, kind: input.kind, ...data, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
  }
  const old = await db.customField.findFirst({ where: { id, companyId } });
  if (!old) throw new NotFoundError("Field not found");
  if (old.kind !== input.kind || old.record !== input.record) throw new ValidationError("A field's type and where it goes can't change. Turn this one off and add a new one.");
  return db.customField.update({ where: { id }, data });
}

/** Off = hidden on records; values stay and come back if it's turned on again. */
export async function setCustomFieldActive(actor: Actor, companyId: string, id: string, active: boolean) {
  ownerOf(actor, companyId);
  const { count } = await db.customField.updateMany({ where: { id, companyId }, data: { active } });
  if (!count) throw new NotFoundError("Field not found");
}

type Loaded = { companyIds: string[]; values: Record<string, string>; save: (values: Record<string, string>) => Promise<unknown> };

/** Loads the record through its own access rules, and says which companies' fields apply to it. */
async function loadRecord(actor: Actor, record: FieldRecord, id: string): Promise<Loaded> {
  const asValues = (j: Prisma.JsonValue) => (j && typeof j === "object" && !Array.isArray(j) ? (j as Record<string, string>) : {});
  if (record === "customer") {
    const c = await getCustomer(actor, id);
    const companies = (await listCompanies(actor)).map((x) => x.id);
    return { companyIds: companies, values: asValues(c.customFields), save: (v) => db.customer.update({ where: { id }, data: { customFields: v } }) };
  }
  if (record === "lead") {
    const l = await getLead(actor, id);
    const service = await db.company.findFirst({ where: { kind: "service" }, select: { id: true } });
    return { companyIds: service ? [service.id] : [], values: asValues(l.customFields), save: (v) => db.lead.update({ where: { id }, data: { customFields: v } }) };
  }
  if (record === "deal") {
    const d = await getDeal(actor, id);
    return { companyIds: [d.companyId], values: asValues(d.customFields), save: (v) => db.deal.update({ where: { id }, data: { customFields: v } }) };
  }
  const row = await db.job.findUnique({ where: { id }, select: { leadId: true } });
  if (!row) throw new NotFoundError("Job not found");
  const j = row.leadId ? await getJob(actor, id) : await getRemodelJob(actor, id);
  return { companyIds: [j.companyId], values: asValues(j.customFields), save: (v) => db.job.update({ where: { id }, data: { customFields: v } }) };
}

export type FieldView = { id: string; label: string; kind: FieldKind; options: string[]; value: string; shown: string; companyId: string; company: string };

function shownValue(kind: string, v: string) {
  if (!v) return "";
  if (kind === "yesno") return v === "yes" ? "Yes" : "No";
  if (kind === "date") return new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${v}T12:00:00Z`));
  return v;
}

/** The active fields for this record (from the companies it belongs to that this person works in) with their values. */
export async function recordFields(actor: Actor, record: FieldRecord, id: string): Promise<FieldView[]> {
  const r = await loadRecord(actor, record, id);
  const ids = r.companyIds.filter((c) => canWorkIn(actor, c));
  if (!ids.length) return [];
  const fields = await db.customField.findMany({ where: { companyId: { in: ids }, record, active: true }, orderBy: [{ companyId: "asc" }, { sortOrder: "asc" }, { createdAt: "asc" }], include: { company: { select: { shortName: true } } } });
  return fields.map((f) => ({ id: f.id, label: f.label, kind: f.kind as FieldKind, options: f.options, value: r.values[f.id] ?? "", shown: shownValue(f.kind, r.values[f.id] ?? ""), companyId: f.companyId, company: f.company.shortName }));
}

function checkValue(f: { label: string; kind: string; options: string[] }, raw: string) {
  const v = raw.trim();
  if (!v) return "";
  switch (f.kind) {
    case "number": {
      const n = v.replace(/,/g, "");
      if (!/^-?\d+(\.\d+)?$/.test(n)) throw new ValidationError(`${f.label} should be a number`);
      return n;
    }
    case "date":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(v))) throw new ValidationError(`${f.label} should be a date`);
      return v;
    case "yesno":
      if (v !== "yes" && v !== "no") throw new ValidationError(`${f.label} should be yes or no`);
      return v;
    case "choice":
      if (!f.options.includes(v)) throw new ValidationError(`${f.label}: pick one of the choices`);
      return v;
    default:
      if (v.length > 500) throw new ValidationError(`${f.label} can be up to 500 characters`);
      return v;
  }
}

/** Saves the values given (field id -> text). Blank clears a value. Only fields this record shows can be set. */
export async function saveRecordFields(actor: Actor, record: FieldRecord, id: string, raw: Record<string, string>) {
  if (actor.kind !== "user" || actor.role === "tech") throw new ForbiddenError("Only the office can change these");
  const r = await loadRecord(actor, record, id);
  const fields = await db.customField.findMany({ where: { companyId: { in: r.companyIds.filter((c) => canWorkIn(actor, c)) }, record, active: true } });
  const byId = new Map(fields.map((f) => [f.id, f]));
  const next = { ...r.values };
  for (const [fid, v] of Object.entries(raw)) {
    const f = byId.get(fid);
    if (!f) throw new ValidationError("That field isn't on this record");
    // An unchanged value stays as it is, even if its choice was since taken off the list.
    const checked = v.trim() === (r.values[fid] ?? "") ? v.trim() : checkValue(f, v);
    if (checked) next[fid] = checked;
    else delete next[fid];
  }
  await r.save(next);
}
