// Bulldog job extras (DripJobs-style): colored labels on jobs, photos/PDFs kept on a job, and the crew work order
// (a printable page: where, when, what to do; no prices). Nothing here is sent to anyone.

import { z } from "zod";
import { db } from "@/lib/db";
import { docStyleOf } from "@/lib/company-look";
import { randomToken } from "@/lib/crypto";
import { LABEL_COLORS, USUAL_LABELS } from "@/lib/job-label-colors";
import { getBlobStore } from "@/lib/integrations/blob";
import { ForbiddenError, NotFoundError, SYSTEM, ValidationError, canWorkIn, isOwner, runsService, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { requireCompany } from "./companies";

const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);

async function remodelJob(actor: Actor, jobId: string) {
  const job = await db.job.findUnique({ where: { id: jobId }, include: { company: { select: { kind: true } } } });
  if (!job || !canWorkIn(actor, job.companyId)) throw new NotFoundError("Job not found");
  if (job.company.kind !== "remodel") throw new ValidationError("This is for remodeling jobs");
  return job;
}

// ---------- labels ----------

export async function listJobLabels(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  return db.jobLabel.findMany({ where: { companyId }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }], include: { _count: { select: { jobs: true, deals: true, leads: true } } } });
}

const labelInput = z.object({ name: z.string().trim().min(1, "Give the label a name").max(40, "Keep it under 40 characters"), color: z.enum(LABEL_COLORS) });

function ownerOf(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change job labels");
}

export async function saveJobLabel(actor: Actor, companyId: string, labelId: string | null, raw: z.input<typeof labelInput>) {
  ownerOf(actor, companyId);
  const data = labelInput.parse(raw);
  const clash = await db.jobLabel.findFirst({ where: { companyId, name: { equals: data.name, mode: "insensitive" }, ...(labelId ? { id: { not: labelId } } : {}) } });
  if (clash) throw new ValidationError(`There is already a label called ${clash.name}`);
  if (labelId) {
    const { count } = await db.jobLabel.updateMany({ where: { id: labelId, companyId }, data });
    if (!count) throw new NotFoundError("Label not found");
    return;
  }
  const last = await db.jobLabel.aggregate({ where: { companyId }, _max: { sortOrder: true } });
  await db.jobLabel.create({ data: { ...data, companyId, sortOrder: (last._max.sortOrder ?? -1) + 1 } });
}

/** Removes the label from every job that has it. */
export async function deleteJobLabel(actor: Actor, companyId: string, labelId: string) {
  ownerOf(actor, companyId);
  const { count } = await db.jobLabel.deleteMany({ where: { id: labelId, companyId } });
  if (!count) throw new NotFoundError("Label not found");
}

/** Adds DripJobs' usual labels that the company doesn't have yet. Returns how many were added. */
export async function addUsualLabels(actor: Actor, companyId: string) {
  ownerOf(actor, companyId);
  const have = new Set((await db.jobLabel.findMany({ where: { companyId }, select: { name: true } })).map((l) => l.name.toLowerCase()));
  const last = await db.jobLabel.aggregate({ where: { companyId }, _max: { sortOrder: true } });
  let order = (last._max.sortOrder ?? -1) + 1;
  const add = USUAL_LABELS.filter(([n]) => !have.has(n.toLowerCase())).map(([name, color]) => ({ companyId, name, color, sortOrder: order++ }));
  if (add.length) await db.jobLabel.createMany({ data: add, skipDuplicates: true });
  return add.length;
}

/** Turns one label on or off for a job. */
export async function setJobLabel(actor: Actor, jobId: string, labelId: string, on: boolean) {
  const job = await remodelJob(actor, jobId);
  const label = await db.jobLabel.findFirst({ where: { id: labelId, companyId: job.companyId } });
  if (!label) throw new NotFoundError("Label not found");
  await db.$transaction(async (tx) => {
    await tx.job.update({ where: { id: jobId }, data: { labels: on ? { connect: { id: labelId } } : { disconnect: { id: labelId } } } });
    await recordActivity(tx, actor, { type: "job_label", jobId, customerId: job.customerId, body: `${on ? "Label added" : "Label removed"}: ${label.name}` });
  });
}

/** A note on the job's activity, from its card. */
export async function addJobNote(actor: Actor, jobId: string, text: string) {
  const job = await remodelJob(actor, jobId);
  const body = text.trim();
  if (!body) throw new ValidationError("Write the note first");
  if (body.length > 10_000) throw new ValidationError("That note is too long");
  await db.$transaction((tx) => recordActivity(tx, actor, { type: "note", jobId, customerId: job.customerId, body }));
}

// ---------- files ----------

/** 10 MB, as DripJobs. On Vercel the browser sends files straight to Blob (directUploads); locally they come through the server. */
export const MAX_JOB_FILE = 10 * 1024 * 1024;
export const JOB_FILE_TYPES = ["image/png", "image/jpeg", "image/gif", "image/webp", "image/heic", "image/heif", "application/pdf"];

function checkJobFile(size: number, type: string) {
  if (!size) throw new ValidationError("Pick a file");
  if (size > MAX_JOB_FILE) throw new ValidationError("Files can be up to 10 MB");
  if (!JOB_FILE_TYPES.includes(type)) throw new ValidationError("Photos and PDFs only");
}

const safeName = (name: string) => name.replace(/[^\w.-]+/g, "_").slice(-80);
/** Where a job's files live in the store; direct uploads must land under it. */
const jobFilePrefix = (jobId: string) => `jobs/${jobId}/`;

export async function jobFiles(actor: Actor, jobId: string) {
  await remodelJob(actor, jobId);
  return db.jobFile.findMany({ where: { jobId }, orderBy: { createdAt: "desc" } });
}

async function saveJobFileRow(actor: Actor, job: { id: string; customerId: string | null }, file: { name: string; blobPath: string; contentType: string; size: number }) {
  await db.$transaction(async (tx) => {
    await tx.jobFile.create({ data: { jobId: job.id, name: file.name.slice(0, 200), blobPath: file.blobPath, contentType: file.contentType, size: file.size, uploadedByName: nameOf(actor) } });
    await recordActivity(tx, actor, { type: "job_file", jobId: job.id, customerId: job.customerId, body: `File added: ${file.name}` });
  });
}

export async function addJobFile(actor: Actor, jobId: string, file: { name: string; type: string; bytes: Buffer }) {
  checkJobFile(file.bytes.length, file.type);
  const job = await remodelJob(actor, jobId);
  const blobPath = `${jobFilePrefix(job.id)}${randomToken(8)}-${safeName(file.name)}`;
  await getBlobStore().put(blobPath, file.bytes, file.type);
  await saveJobFileRow(actor, job, { name: file.name, blobPath, contentType: file.type, size: file.bytes.length });
}

/** Before the browser sends a file straight to the store: may this person add it to this job, and under what path? */
export async function startDirectJobUpload(actor: Actor, jobId: string, pathname: string) {
  const job = await remodelJob(actor, jobId);
  const prefix = jobFilePrefix(job.id);
  if (!pathname.startsWith(prefix) || pathname.includes("..") || pathname.length > 200) throw new ValidationError("That file can't go there");
  return { allowedContentTypes: JOB_FILE_TYPES, maximumSizeInBytes: MAX_JOB_FILE };
}

/** After a direct upload: check what actually arrived (size, type) and list it on the job. Anything wrong is deleted. */
export async function finishDirectJobUpload(actor: Actor, jobId: string, raw: { pathname: string; name: string }) {
  const job = await remodelJob(actor, jobId);
  const pathname = String(raw.pathname ?? "");
  if (!pathname.startsWith(jobFilePrefix(job.id)) || pathname.includes("..")) throw new ValidationError("That file can't go there");
  if (await db.jobFile.findFirst({ where: { blobPath: pathname }, select: { id: true } })) return; // pressed twice
  const store = getBlobStore();
  const st = await store.stat(pathname);
  if (!st) throw new ValidationError("The upload didn't arrive. Try again.");
  const type = st.contentType.split(";")[0]!.trim();
  try {
    checkJobFile(st.size, type);
  } catch (e) {
    await store.del(pathname);
    throw e;
  }
  await saveJobFileRow(actor, job, { name: String(raw.name ?? "").trim() || pathname.split("/").pop()!, blobPath: pathname, contentType: type, size: st.size });
}

/** A fresh store path for a file the browser is about to send. */
export const newJobFilePath = (jobId: string, name: string) => `${jobFilePrefix(jobId)}${randomToken(8)}-${safeName(name)}`;

export async function setJobFileOnWorkOrder(actor: Actor, jobId: string, fileId: string, on: boolean) {
  await remodelJob(actor, jobId);
  const { count } = await db.jobFile.updateMany({ where: { id: fileId, jobId }, data: { onWorkOrder: on } });
  if (!count) throw new NotFoundError("File not found");
}

export async function deleteJobFile(actor: Actor, jobId: string, fileId: string) {
  const job = await remodelJob(actor, jobId);
  const f = await db.jobFile.findFirst({ where: { id: fileId, jobId } });
  if (!f) throw new NotFoundError("File not found");
  await db.jobFile.delete({ where: { id: fileId } });
  await getBlobStore().del(f.blobPath);
  await recordActivity(db, actor, { type: "job_file", jobId, customerId: job.customerId, body: `File removed: ${f.name}` });
}

export async function jobFile(actor: Actor, jobId: string, fileId: string) {
  await remodelJob(actor, jobId);
  const f = await db.jobFile.findFirst({ where: { id: fileId, jobId } });
  if (!f) throw new NotFoundError("File not found");
  return { file: f, blob: await getBlobStore().get(f.blobPath) };
}


// ---------- work order ----------

/**
 * What the crew needs on site: address, contact, the days, the approved scope (the chosen package, the options the
 * customer took, and accepted change orders), the crew note, the checklist and the photos marked for it. No prices.
 */
export async function workOrder(actor: Actor, jobId: string) {
  const base = await remodelJob(actor, jobId);
  return { ...(await buildWorkOrder(base.id)), crewToken: base.workOrderToken };
}

async function buildWorkOrder(jobId: string) {
  const job = await db.job.findUniqueOrThrow({
    where: { id: jobId },
    include: {
      company: { select: { name: true, phone: true, docStyle: true } },
      customer: { select: { id: true, name: true, phone: true } },
      property: true,
      events: { orderBy: [{ startDate: "asc" }, { startTime: "asc" }] },
      files: { where: { onWorkOrder: true }, orderBy: { createdAt: "asc" } },
      quotes: { where: { status: "accepted" }, orderBy: { acceptedAt: "asc" }, include: { items: { orderBy: { sortOrder: "asc" } }, packages: true } },
      changeOrders: { where: { status: "accepted" }, orderBy: { acceptedAt: "asc" }, include: { items: { orderBy: { sortOrder: "asc" } } } },
    },
  });
  const [tasks, crew] = await Promise.all([
    db.jobTask.findMany({ where: { jobId }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] }),
    db.worker.findMany({ where: { companyIds: { has: job.companyId } }, select: { id: true, firstName: true, lastName: true } }),
  ]);
  const crewName = new Map(crew.map((c) => [c.id, `${c.firstName} ${c.lastName}`.trim()]));
  // Settings -> PDF options says what is on it. What's off is left out here, so it never reaches the crew's page.
  const show = docStyleOf(job.company.docStyle).workOrder;
  const line = (i: { name: string; description: string; qty: number; unit: string }) => ({ name: i.name, description: show.description ? i.description : "", qty: show.quantity ? i.qty : null, unit: i.unit });
  const filled = async (record: "job" | "customer", id: string | undefined) => (id ? (await (await import("./custom-fields")).recordFields(SYSTEM("Work order"), record, id)).filter((f) => f.value && f.companyId === job.companyId).map((f) => ({ label: f.label, shown: f.shown })) : []);
  const [jobFields, customerFields] = await Promise.all([show.jobFields ? filled("job", job.id) : [], show.customerFields ? filled("customer", job.customer?.id) : []]);
  return {
    show,
    jobFields,
    customerFields,
    job: { id: job.id, number: job.number, title: job.title, notes: show.instructions ? job.notes : "", startDate: job.startDate, endDate: job.endDate },
    company: { name: job.company.name, phone: job.company.phone },
    customer: job.customer ? { name: job.customer.name, phone: show.phone ? job.customer.phone : null } : null,
    property: show.address ? job.property : null,
    days: job.events.map((e) => ({ id: e.id, type: e.type, title: e.title, startDate: e.startDate, endDate: e.endDate, startTime: e.startTime, endTime: e.endTime, notes: e.notes, crew: e.crewIds.map((id) => crewName.get(id) ?? "Former crew") })),
    scope: job.quotes.map((q) => ({
      number: q.number,
      title: q.displayName,
      crewNote: show.crewNote ? q.crewNote : "",
      clientNote: show.clientNote ? q.clientNote : "",
      packageName: q.packages.find((p) => p.id === q.acceptedPackageId)?.name ?? null,
      items: q.items.filter((i) => (!i.packageId || i.packageId === q.acceptedPackageId) && (!i.optional || q.acceptedOptionIds.includes(i.id))).map(line),
    })),
    changes: job.changeOrders.map((c) => ({ number: c.number, title: c.title, items: c.items.map((i) => ({ ...line(i), credit: i.unitCents < 0 })) })),
    tasks: (show.checklist ? tasks : []).map((t) => ({ id: t.id, title: t.title, done: Boolean(t.doneAt) })),
    photos: job.files.map((f) => ({ id: f.id, name: f.name, contentType: f.contentType })),
  };
}

/** Turns on the crew's private work order link (go.<host>/wo/<token>); keeps the link if it's already on. */
export async function startCrewLink(actor: Actor, jobId: string) {
  const job = await remodelJob(actor, jobId);
  if (job.workOrderToken) return job.workOrderToken;
  const token = randomToken(24);
  await db.$transaction(async (tx) => {
    await tx.job.update({ where: { id: job.id }, data: { workOrderToken: token } });
    await recordActivity(tx, actor, { type: "job_crew_link", jobId: job.id, customerId: job.customerId, body: "Crew work order link turned on" });
  });
  return token;
}

/** Turns the crew link off: the old link stops working at once. */
export async function stopCrewLink(actor: Actor, jobId: string) {
  const job = await remodelJob(actor, jobId);
  if (!job.workOrderToken) return;
  await db.$transaction(async (tx) => {
    await tx.job.update({ where: { id: job.id }, data: { workOrderToken: null } });
    await recordActivity(tx, actor, { type: "job_crew_link", jobId: job.id, customerId: job.customerId, body: "Crew work order link turned off" });
  });
}

/**
 * What the crew sees by private link: the work order without the customer's name or phone and without the office's
 * job notes. Null when the link is off or wrong.
 */
export async function workOrderByToken(token: string) {
  if (!token || token.length < 20) return null;
  const job = await db.job.findUnique({ where: { workOrderToken: token }, select: { id: true, company: { select: { kind: true } } } });
  if (!job || job.company.kind !== "remodel") return null;
  const wo = await buildWorkOrder(job.id);
  return { ...wo, customer: null, customerFields: [], job: { ...wo.job, notes: "" } };
}

/** One photo marked for the work order, by the crew link. */
export async function workOrderFileByToken(token: string, fileId: string) {
  if (!token || token.length < 20) return null;
  const f = await db.jobFile.findFirst({ where: { id: fileId, onWorkOrder: true, job: { workOrderToken: token, company: { kind: "remodel" } } } });
  if (!f) return null;
  return { file: f, blob: await getBlobStore().get(f.blobPath) };
}

/** DripJobs "Work Orders": live jobs with their next day on the schedule and who's on it. */
export async function workOrderList(actor: Actor, companyId: string, today: string) {
  requireCompany(actor, companyId);
  const jobs = await db.job.findMany({
    where: { companyId, leadId: null, status: { in: ["scheduled", "in_progress", "on_hold"] } },
    include: {
      customer: { select: { name: true } },
      property: { select: { street: true, city: true } },
      events: { where: { endDate: { gte: today } }, orderBy: [{ startDate: "asc" }, { startTime: "asc" }], take: 1 },
      _count: { select: { events: true, files: { where: { onWorkOrder: true } } } },
    },
    take: 500,
  });
  const crew = await db.worker.findMany({ where: { companyIds: { has: companyId } }, select: { id: true, firstName: true, lastName: true } });
  const crewName = new Map(crew.map((c) => [c.id, `${c.firstName} ${c.lastName}`.trim()]));
  return jobs
    .map((j) => ({ ...j, next: j.events[0] ? { ...j.events[0], crew: j.events[0].crewIds.map((id) => crewName.get(id) ?? "Former crew") } : null }))
    .sort((a, b) => (a.next?.startDate ?? a.startDate ?? "9999").localeCompare(b.next?.startDate ?? b.startDate ?? "9999"));
}

/** Turns one label on or off for a deal (DripJobs card labels go on deal cards too). */
export async function setDealLabel(actor: Actor, dealId: string, labelId: string, on: boolean) {
  const deal = await db.deal.findUnique({ where: { id: dealId } });
  if (!deal || !canWorkIn(actor, deal.companyId)) throw new NotFoundError("Deal not found");
  const label = await db.jobLabel.findFirst({ where: { id: labelId, companyId: deal.companyId } });
  if (!label) throw new NotFoundError("Label not found");
  await db.$transaction(async (tx) => {
    await tx.deal.update({ where: { id: dealId }, data: { labels: on ? { connect: { id: labelId } } : { disconnect: { id: labelId } } } });
    await recordActivity(tx, actor, { type: "deal_label", dealId, customerId: deal.customerId, body: `${on ? "Label added" : "Label removed"}: ${label.name}` });
  });
}

/** Degree's leads use Degree's labels. Office people who run Degree add or remove them. */
export async function setLeadLabel(actor: Actor, leadId: string, labelId: string, on: boolean) {
  if (!runsService(actor)) throw new ForbiddenError("Only the office can label leads");
  const lead = await db.lead.findUnique({ where: { id: leadId } });
  if (!lead) throw new NotFoundError("Lead not found");
  const label = await db.jobLabel.findFirst({ where: { id: labelId, company: { kind: "service" } } });
  if (!label) throw new NotFoundError("Label not found");
  await db.$transaction(async (tx) => {
    await tx.lead.update({ where: { id: leadId }, data: { labels: on ? { connect: { id: labelId } } : { disconnect: { id: labelId } } } });
    await recordActivity(tx, actor, { type: "lead_label", leadId, customerId: lead.customerId, body: `${on ? "Label added" : "Label removed"}: ${label.name}` });
  });
}
