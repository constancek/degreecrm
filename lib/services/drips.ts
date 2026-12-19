// Bulldog drips (DripJobs "Drips"): per stage of the sales board (or a job status), sequences of email / text steps,
// each sent a set time after the card entered the stage. One sequence per stage is the default: a card entering the
// stage starts on it. The office can stop a card's drip or put it on another sequence of the same stage.
//
// How it runs: every deal stage write already calls `noteCardMoved` (automations.ts), which calls `dripCardMoved`;
// every remodel job status write calls `dripJobMoved`. Both stop drips from the stage the card left and start the
// default of the stage it entered (one DripSend row per active step, due = entry + wait). The tick (`runDueDrips`)
// sends what is due, re-checking at that moment: the company switch (Settings -> Automatic messages), the sequence and
// step switches, the card still being in the stage, the contact's opt-outs, and texting hours (9 am-8 pm ET, Mon-Sat).
// Everything goes through messaging.ts (test mode reaches test addresses only) and is logged as OutboundMessage "drip".

import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { db, type Tx } from "@/lib/db";
import { randomToken } from "@/lib/crypto";
import { appUrl, clientUrl } from "@/lib/env";
import { DRIP_BUTTONS, autoOn, optOutReason, type OptOutKey, OPT_OUTS } from "@/lib/auto-messages";
import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import { JOB_COLUMN_LABEL, jobColumn } from "@/lib/job-stages";
import { fillTemplate } from "@/lib/message-templates";
import { formatCents } from "@/lib/money";
import { ForbiddenError, NotFoundError, SYSTEM, ValidationError, canWorkIn, isOwner, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { placeOf, textAllowedAt, triggerBoards, type Card } from "./automations";
import { requireCompany } from "./companies";
import { setAutoOn } from "./auto-settings";
import { sendEmailAs, sendTextAs } from "./messaging";

type Client = Tx | typeof db;
export type DripBoard = "deal" | "pipeline" | "job";
/** Jobs Pipeline columns drips can start from (lib/job-stages.ts). */
export const JOB_DRIP_STAGES = ["accepted", "scheduled", "materials", "in_progress", "complete", "on_hold"] as const;

// ---- Boards and stages -------------------------------------------------------------------------

export type DripStage = { key: string; label: string };
export type DripBoardInfo = { board: DripBoard; pipelineId: string | null; name: string; stages: DripStage[] };

/** Sales boards (built-in + the owner's pipelines) and the jobs board, each with the stages drips can start from. */
export async function dripBoards(actor: Actor, companyId: string): Promise<DripBoardInfo[]> {
  await remodel(actor, companyId);
  const sales = (await triggerBoards(actor, companyId)).filter((b) => b.board !== "lead");
  return [
    ...sales.map((b) => ({ board: b.board as DripBoard, pipelineId: b.pipelineId, name: b.name, stages: b.stages.filter((s) => s.key !== "won") })),
    { board: "job", pipelineId: null, name: "Jobs pipeline", stages: JOB_DRIP_STAGES.map((s) => ({ key: s, label: JOB_COLUMN_LABEL[s] })) },
  ];
}

async function remodel(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const c = await db.company.findUnique({ where: { id: companyId } });
  if (!c) throw new NotFoundError("Company not found");
  if (c.kind !== "remodel") throw new ValidationError("Drips are for Bulldog's sales and jobs pipelines");
  return c;
}

function owner(actor: Actor) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner changes drips");
}

/** The Drips page: every stage of one board with its sequences, steps and how they did. */
export async function dripOverview(actor: Actor, companyId: string, board: DripBoard, pipelineId: string | null = null) {
  const company = await remodel(actor, companyId);
  const boards = await dripBoards(actor, companyId);
  const info = boards.find((b) => b.board === board && b.pipelineId === pipelineId) ?? boards[0]!;
  const seqs = await db.dripSequence.findMany({
    where: { companyId, board: info.board, pipelineId: info.pipelineId },
    orderBy: [{ isDefault: "desc" }, { sortOrder: "asc" }, { createdAt: "asc" }],
    include: { steps: { orderBy: [{ waitMinutes: "asc" }, { sortOrder: "asc" }] }, _count: { select: { enrollments: { where: { status: "active" } } } } },
  });
  const stepIds = seqs.flatMap((s) => s.steps.map((st) => st.id));
  const stats = await stepStats(stepIds);
  return {
    on: autoOn(company, "drips"),
    sendMode: company.sendMode,
    boards: boards.map((b) => ({ board: b.board, pipelineId: b.pipelineId, name: b.name })),
    board: info,
    stages: info.stages.map((st) => {
      const mine = seqs.filter((s) => s.stageKey === st.key);
      return {
        ...st,
        sequences: mine.map((s) => ({
          id: s.id,
          name: s.name,
          isDefault: s.isDefault,
          active: s.active,
          running: s._count.enrollments,
          steps: s.steps.map((x) => ({ ...x, ...(stats.get(x.id) ?? { sent: 0, opened: 0 }) })),
        })),
        dripCount: mine.reduce((n, s) => n + s.steps.length, 0),
      };
    }),
  };
}

/** Per step: emails sent and opened (texts have no open tracking). */
async function stepStats(stepIds: string[]) {
  const out = new Map<string, { sent: number; opened: number }>();
  if (!stepIds.length) return out;
  const sends = await db.dripSend.findMany({ where: { stepId: { in: stepIds }, status: "sent" }, select: { id: true, stepId: true } });
  const msgs = sends.length ? await db.outboundMessage.findMany({ where: { kind: "drip", recordId: { in: sends.map((s) => s.id) }, channel: "email", status: "sent" }, select: { recordId: true, openedAt: true } }) : [];
  const stepOf = new Map(sends.map((s) => [s.id, s.stepId]));
  for (const m of msgs) {
    const id = stepOf.get(m.recordId)!;
    const s = out.get(id) ?? { sent: 0, opened: 0 };
    s.sent++;
    if (m.openedAt) s.opened++;
    out.set(id, s);
  }
  return out;
}

// ---- Setting them up (owner) --------------------------------------------------------------------

const sequenceInput = z.object({
  board: z.enum(["deal", "pipeline", "job"]),
  pipelineId: z.string().nullable().default(null),
  stageKey: z.string().min(1, "Pick a stage"),
  name: z.string().trim().min(1, "Name the sequence").max(100, "Up to 100 characters"),
});

export async function saveSequence(actor: Actor, companyId: string, id: string | null, raw: z.input<typeof sequenceInput>) {
  owner(actor);
  await remodel(actor, companyId);
  if (id) {
    const name = sequenceInput.shape.name.parse(raw.name);
    const res = await db.dripSequence.updateMany({ where: { id, companyId }, data: { name } });
    if (!res.count) throw new NotFoundError("Sequence not found");
    return db.dripSequence.findUniqueOrThrow({ where: { id } });
  }
  const input = sequenceInput.parse(raw);
  const boards = await dripBoards(actor, companyId);
  const board = boards.find((b) => b.board === input.board && b.pipelineId === input.pipelineId);
  if (!board || !board.stages.some((s) => s.key === input.stageKey)) throw new ValidationError("Pick a stage on that pipeline");
  if ((await db.dripSequence.count({ where: { companyId } })) >= 200) throw new ValidationError("Up to 200 sequences");
  const others = await db.dripSequence.count({ where: { companyId, board: input.board, pipelineId: input.pipelineId, stageKey: input.stageKey } });
  return db.dripSequence.create({ data: { ...input, companyId, isDefault: others === 0, sortOrder: others } });
}

/** Makes this the sequence cards entering its stage start on. */
export async function setDefaultSequence(actor: Actor, companyId: string, id: string) {
  owner(actor);
  await remodel(actor, companyId);
  const s = await db.dripSequence.findFirst({ where: { id, companyId } });
  if (!s) throw new NotFoundError("Sequence not found");
  await db.$transaction([
    db.dripSequence.updateMany({ where: { companyId, board: s.board, pipelineId: s.pipelineId, stageKey: s.stageKey }, data: { isDefault: false } }),
    db.dripSequence.update({ where: { id }, data: { isDefault: true } }),
  ]);
}

export async function setSequenceActive(actor: Actor, companyId: string, id: string, active: boolean) {
  owner(actor);
  await remodel(actor, companyId);
  const res = await db.dripSequence.updateMany({ where: { id, companyId }, data: { active } });
  if (!res.count) throw new NotFoundError("Sequence not found");
}

/** Deletes it; cards on it stop (what was sent stays in their history). */
export async function deleteSequence(actor: Actor, companyId: string, id: string) {
  owner(actor);
  await remodel(actor, companyId);
  const s = await db.dripSequence.findFirst({ where: { id, companyId } });
  if (!s) throw new NotFoundError("Sequence not found");
  await db.$transaction(async (tx) => {
    await tx.dripSequence.delete({ where: { id } });
    if (s.isDefault) {
      const next = await tx.dripSequence.findFirst({ where: { companyId, board: s.board, pipelineId: s.pipelineId, stageKey: s.stageKey }, orderBy: { sortOrder: "asc" } });
      if (next) await tx.dripSequence.update({ where: { id: next.id }, data: { isDefault: true } });
    }
  });
}

const stepInput = z
  .object({
    name: z.string().trim().min(1, "Name the drip").max(100, "Up to 100 characters"),
    active: z.boolean().default(true),
    immediate: z.boolean().default(false),
    waitAmount: z.coerce.number().int("Whole numbers only").min(0, "The wait can't be negative").default(0),
    waitUnit: z.enum(["minutes", "hours", "days"]).default("days"),
    method: z.enum(["email", "sms", "both"], { message: "Pick email, text or both" }),
    subject: z.string().trim().max(200, "Subject: up to 200 characters").default(""),
    body: z.string().trim().max(20_000, "Email: too long").default(""),
    smsBody: z.string().trim().max(1200, "Text: up to 1,200 characters").default(""),
  })
  .transform((s) => ({ ...s, waitMinutes: s.immediate ? 0 : s.waitAmount * (s.waitUnit === "days" ? 1440 : s.waitUnit === "hours" ? 60 : 1) }))
  .superRefine((s, ctx) => {
    if (s.waitMinutes > 365 * 1440) ctx.addIssue({ code: "custom", message: "Up to a year after the trigger" });
    if (!s.immediate && s.waitMinutes === 0) ctx.addIssue({ code: "custom", message: "Give a wait, or choose Send immediately" });
    if (s.method !== "sms" && (!s.subject || !s.body)) ctx.addIssue({ code: "custom", message: "Write the email subject and message" });
    if (s.method !== "email" && !s.smsBody) ctx.addIssue({ code: "custom", message: "Write the text message" });
  });
export type StepInput = z.input<typeof stepInput>;

export async function saveStep(actor: Actor, companyId: string, sequenceId: string, stepId: string | null, raw: StepInput) {
  owner(actor);
  await remodel(actor, companyId);
  const seq = await db.dripSequence.findFirst({ where: { id: sequenceId, companyId }, include: { _count: { select: { steps: true } } } });
  if (!seq) throw new NotFoundError("Sequence not found");
  const s = stepInput.parse(raw);
  const data = { name: s.name, active: s.active, waitMinutes: s.waitMinutes, method: s.method, subject: s.method === "sms" ? "" : s.subject, body: s.method === "sms" ? "" : s.body, smsBody: s.method === "email" ? "" : s.smsBody };
  if (stepId) {
    const res = await db.dripStep.updateMany({ where: { id: stepId, sequenceId }, data });
    if (!res.count) throw new NotFoundError("Drip not found");
    return db.dripStep.findUniqueOrThrow({ where: { id: stepId } });
  }
  if (seq._count.steps >= 30) throw new ValidationError("Up to 30 drips in a sequence");
  return db.dripStep.create({ data: { ...data, sequenceId, sortOrder: seq._count.steps } });
}

export async function setStepActive(actor: Actor, companyId: string, stepId: string, active: boolean) {
  owner(actor);
  await remodel(actor, companyId);
  const res = await db.dripStep.updateMany({ where: { id: stepId, sequence: { companyId } }, data: { active } });
  if (!res.count) throw new NotFoundError("Drip not found");
}

export async function deleteStep(actor: Actor, companyId: string, stepId: string) {
  owner(actor);
  await remodel(actor, companyId);
  const res = await db.dripStep.deleteMany({ where: { id: stepId, sequence: { companyId } } });
  if (!res.count) throw new NotFoundError("Drip not found");
}

/** Owner: drips on or off for the whole company (Settings -> Automatic messages and the Drips page). */
export async function setDripsOn(actor: Actor, companyId: string, on: boolean) {
  owner(actor);
  await remodel(actor, companyId);
  await setAutoOn(actor, companyId, "drips", on);
}

// ---- Starting and stopping ------------------------------------------------------------------------

type Place = { companyId: string; board: DripBoard; pipelineId: string | null; key: string };
type Target = { dealId?: string; jobId?: string; customerId: string };

const samePlace = (s: { board: string; pipelineId: string | null; stageKey: string }, p: Place) => s.board === p.board && s.pipelineId === p.pipelineId && s.stageKey === p.key;

async function stopActive(tx: Client, where: { dealId?: string; jobId?: string }, reason: string, keep?: Place) {
  const active = await tx.dripEnrollment.findMany({ where: { ...where, status: "active" }, include: { sequence: { select: { board: true, pipelineId: true, stageKey: true } } } });
  const stop = active.filter((e) => !keep || !samePlace(e.sequence, keep));
  if (!stop.length) return { kept: active.length - stop.length };
  const ids = stop.map((e) => e.id);
  await tx.dripEnrollment.updateMany({ where: { id: { in: ids } }, data: { status: "stopped", stoppedReason: reason, stoppedAt: new Date() } });
  await tx.dripSend.updateMany({ where: { enrollmentId: { in: ids }, status: "pending" }, data: { status: "skipped", note: reason } });
  return { kept: active.length - stop.length };
}

async function enroll(tx: Client, sequenceId: string, place: Place, target: Target, now: Date, by: string) {
  const steps = await tx.dripStep.findMany({ where: { sequenceId, active: true } });
  const e = await tx.dripEnrollment.create({ data: { companyId: place.companyId, sequenceId, dealId: target.dealId ?? null, jobId: target.jobId ?? null, customerId: target.customerId, stageKey: place.key, startedAt: now, startedBy: by } });
  if (steps.length) await tx.dripSend.createMany({ data: steps.map((s) => ({ enrollmentId: e.id, stepId: s.id, dueAt: new Date(now.getTime() + s.waitMinutes * 60_000) })) });
  else await tx.dripEnrollment.update({ where: { id: e.id }, data: { status: "completed" } });
  return e;
}

/** The card is now at `place`: stop drips from elsewhere, start the stage's default unless one is already running. */
async function entered(tx: Client, place: Place, target: Target, now: Date) {
  const where = target.dealId ? { dealId: target.dealId } : { jobId: target.jobId! };
  const { kept } = await stopActive(tx, where, "Left the stage", place);
  if (kept) return;
  const seq = await tx.dripSequence.findFirst({ where: { companyId: place.companyId, board: place.board, pipelineId: place.pipelineId, stageKey: place.key, isDefault: true, active: true } });
  if (!seq) return;
  await enroll(tx, seq.id, place, target, now, "Stage change");
}

/** From noteCardMoved: a Bulldog deal changed stage or column. */
export async function dripCardMoved(tx: Client, card: Card, now = new Date()) {
  if (card.kind !== "deal") return;
  const place = await placeOf(tx, card);
  if (!place) return;
  const deal = await tx.deal.findUnique({ where: { id: card.id }, select: { customerId: true } });
  if (!deal) return;
  await entered(tx, { ...place, board: place.board as DripBoard }, { dealId: card.id, customerId: deal.customerId }, now);
}

/** Call inside the transaction that changed a remodel job's status. */
export async function dripJobMoved(tx: Client, jobId: string, now = new Date()) {
  const job = await tx.job.findUnique({ where: { id: jobId }, select: { companyId: true, status: true, jobStage: true, startDate: true, customerId: true, leadId: true, stageKey: true, startedAt: true } });
  if (!job || job.leadId || !job.customerId) return;
  const key = jobColumn(job);
  // The Jobs List's stage date and start date.
  if (job.stageKey !== (key ?? "cancelled")) {
    await tx.job.update({ where: { id: jobId }, data: { stageKey: key ?? "cancelled", stageAt: now, ...(key === "in_progress" && !job.startedAt ? { startedAt: now } : {}) } });
  }
  if (!key) {
    await stopActive(tx, { jobId }, "Job cancelled");
    return;
  }
  await entered(tx, { companyId: job.companyId, board: "job", pipelineId: null, key }, { jobId, customerId: job.customerId }, now);
}

async function cardPlace(c: Client, e: { dealId: string | null; jobId: string | null }): Promise<Place | null> {
  if (e.dealId) {
    const p = await placeOf(c, { kind: "deal", id: e.dealId });
    return p && { ...p, board: p.board as DripBoard };
  }
  const job = await c.job.findUnique({ where: { id: e.jobId! }, select: { companyId: true, status: true, jobStage: true, startDate: true } });
  const key = job && jobColumn(job);
  return job && key ? { companyId: job.companyId, board: "job", pipelineId: null, key } : null;
}

async function loadCard(actor: Actor, card: { dealId?: string; jobId?: string }) {
  if (card.dealId) {
    const d = await db.deal.findUnique({ where: { id: card.dealId }, select: { id: true, companyId: true, customerId: true } });
    if (!d || !canWorkIn(actor, d.companyId)) throw new NotFoundError("Deal not found");
    return { companyId: d.companyId, target: { dealId: d.id, customerId: d.customerId } as Target };
  }
  const j = await db.job.findUnique({ where: { id: card.jobId ?? "" }, select: { id: true, companyId: true, customerId: true, leadId: true } });
  if (!j || j.leadId || !j.customerId || !canWorkIn(actor, j.companyId)) throw new NotFoundError("Job not found");
  return { companyId: j.companyId, target: { jobId: j.id, customerId: j.customerId } as Target };
}

/** A deal's or job's drips: what runs now, what it sent, and the sequences it could be put on. */
export async function cardDrips(actor: Actor, card: { dealId?: string; jobId?: string }) {
  const { companyId, target } = await loadCard(actor, card);
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  const place = await cardPlace(db, { dealId: target.dealId ?? null, jobId: target.jobId ?? null });
  const where = target.dealId ? { dealId: target.dealId } : { jobId: target.jobId! };
  const [enrollments, options] = await Promise.all([
    db.dripEnrollment.findMany({ where, orderBy: { startedAt: "desc" }, take: 10, include: { sequence: { select: { name: true } }, sends: { include: { step: { select: { name: true, method: true } } }, orderBy: { dueAt: "asc" } } } }),
    place ? db.dripSequence.findMany({ where: { companyId, board: place.board, pipelineId: place.pipelineId, stageKey: place.key }, orderBy: [{ isDefault: "desc" }, { sortOrder: "asc" }], select: { id: true, name: true, isDefault: true, active: true } }) : [],
  ]);
  return { on: autoOn(company, "drips"), enrollments, options };
}

/** Puts the card on one of its stage's sequences (stopping the one running). Waits count from now. */
export async function startDrip(actor: Actor, card: { dealId?: string; jobId?: string }, sequenceId: string, now = new Date()) {
  const { companyId, target } = await loadCard(actor, card);
  const place = await cardPlace(db, { dealId: target.dealId ?? null, jobId: target.jobId ?? null });
  const seq = await db.dripSequence.findFirst({ where: { id: sequenceId, companyId } });
  if (!seq || !place || !samePlace(seq, place)) throw new ValidationError("Pick a sequence for the stage it's in");
  if (!seq.active) throw new ValidationError("That sequence is turned off");
  const by = actor.kind === "user" ? actor.name : actor.label;
  await db.$transaction(async (tx) => {
    await stopActive(tx, target.dealId ? { dealId: target.dealId } : { jobId: target.jobId! }, `Switched to ${seq.name}`);
    await enroll(tx, seq.id, place, target, now, by);
    await recordActivity(tx, actor, { type: "drip_started", dealId: target.dealId, jobId: target.jobId, customerId: target.customerId, body: `Drip started: ${seq.name}` });
  });
}

/** The sequences an On-Site Estimate can start on (its deal lands in Estimate Scheduled), the stage's usual one first. */
export async function estimateDrips(actor: Actor, companyId: string) {
  if (!canWorkIn(actor, companyId)) throw new NotFoundError("Company not found");
  const [company, drips] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: companyId } }),
    db.dripSequence.findMany({ where: { companyId, board: "deal", pipelineId: null, stageKey: "estimate_scheduled", active: true }, orderBy: [{ isDefault: "desc" }, { sortOrder: "asc" }], select: { id: true, name: true, isDefault: true } }),
  ]);
  return { dripsOn: autoOn(company, "drips"), drips };
}

/** A booking form's own sequence instead of the stage's default, in the transaction that made the deal. Does nothing when
 * that sequence is off or isn't for the deal's stage any more (the default then stays). */
export async function switchDealDrip(tx: Client, dealId: string, sequenceId: string, now = new Date()) {
  const place = await cardPlace(tx, { dealId, jobId: null });
  const seq = await tx.dripSequence.findUnique({ where: { id: sequenceId } });
  if (!place || !seq?.active || seq.companyId !== place.companyId || !samePlace(seq, place)) return;
  if (await tx.dripEnrollment.count({ where: { dealId, status: "active", sequenceId } })) return;
  const deal = await tx.deal.findUniqueOrThrow({ where: { id: dealId }, select: { customerId: true } });
  await stopActive(tx, { dealId }, `Switched to ${seq.name}`);
  await enroll(tx, seq.id, place, { dealId, customerId: deal.customerId }, now, "Booking form");
}

export async function stopDrip(actor: Actor, card: { dealId?: string; jobId?: string }) {
  const { target } = await loadCard(actor, card);
  const by = actor.kind === "user" ? actor.name : actor.label;
  await db.$transaction(async (tx) => {
    const active = await tx.dripEnrollment.findMany({ where: { ...(target.dealId ? { dealId: target.dealId } : { jobId: target.jobId! }), status: "active" }, include: { sequence: { select: { name: true } } } });
    if (!active.length) throw new ValidationError("No drip is running");
    await stopActive(tx, target.dealId ? { dealId: target.dealId } : { jobId: target.jobId! }, `Stopped by ${by}`);
    await recordActivity(tx, actor, { type: "drip_stopped", dealId: target.dealId, jobId: target.jobId, customerId: target.customerId, body: `Drip stopped: ${active.map((a) => a.sequence.name).join(", ")}` });
  });
}

// ---- Sending -------------------------------------------------------------------------------------

const DATE = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric" });
const TIME = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" });
const ymd = (s: string | null) => (s ? DATE.format(new Date(`${s}T12:00:00Z`)) : undefined);
const first = (n: string) => n.trim().split(/\s+/)[0] ?? "";
const addr = (p: { street: string; city: string; state?: string | null; zip?: string | null } | null) => (p ? [p.street, p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : undefined);

class Skip extends Error {}

async function loadSend(id: string) {
  return db.dripSend.findUnique({
    where: { id },
    include: {
      step: true,
      enrollment: {
        include: {
          sequence: true,
          customer: true,
          deal: { include: { property: true, owner: true, appointmentUser: true, job: { include: { quotes: { where: { status: { in: ["sent", "accepted"] } }, orderBy: { createdAt: "desc" }, take: 1 } } } } },
          job: { include: { property: true, assignedTo: true, quotes: { where: { status: { in: ["sent", "accepted"] } }, orderBy: { createdAt: "desc" }, take: 1 } } },
        },
      },
    },
  });
}
type Loaded = NonNullable<Awaited<ReturnType<typeof loadSend>>>;

/** Keyword values for one send. Link keywords are filled per channel later. */
async function valuesFor(s: Loaded, company: { name: string; phone: string; website: string }) {
  const e = s.enrollment;
  const c = e.customer;
  const deal = e.deal;
  const job = e.job ?? deal?.job ?? null;
  const sales = deal?.owner ?? (c.ownerId ? await db.user.findUnique({ where: { id: c.ownerId } }) : null);
  const pm = e.job?.assignedTo ?? null;
  const v: Record<string, string | undefined> = {
    "first-name": first(c.name),
    "last-name": c.name.trim().split(/\s+/).slice(1).join(" ") || undefined,
    "contact-name": c.name,
    "customer-name": c.name,
    "company-name": company.name,
    "company-phone": company.phone || undefined,
    "company-website": company.website || undefined,
    "salesperson-name": sales?.name,
    "salesperson-first-name": sales ? first(sales.name) : undefined,
    "salesperson-email": sales?.email,
    "salesperson-phone": sales?.phone ?? undefined,
    "project-manager-name": pm?.name,
    "project-manager-email": pm?.email,
    "project-manager-phone": pm?.phone ?? undefined,
    "deal-name": deal?.title,
    "deal-amount": deal ? formatCents(job?.totalCents || deal.valueCents, { cents: true }) : undefined,
  };
  if (deal?.appointmentAt) {
    const end = deal.appointmentEnd ?? new Date(deal.appointmentAt.getTime() + 3_600_000);
    Object.assign(v, {
      "appointment-date": DATE.format(deal.appointmentAt),
      "appointment-time": TIME.format(deal.appointmentAt),
      "appointment-start-time": TIME.format(deal.appointmentAt),
      "appointment-end-time": TIME.format(end),
      "appointment-location": addr(deal.property),
    });
  }
  if (job) {
    Object.assign(v, {
      "job-name": job.title,
      "job-number": job.number ?? undefined,
      "job-date": ymd(job.startDate),
      "job-start-date": ymd(job.startDate),
      "job-end-date": ymd(job.endDate),
      "job-location": addr((e.job ?? deal?.job)?.propertyId ? (e.job?.property ?? deal?.property ?? null) : (deal?.property ?? null)),
    });
  }
  const links: Record<string, string> = {};
  const quote = (e.job ?? deal?.job)?.quotes[0];
  if (quote) links["view-quote-button"] = `${clientUrl()}/q/${quote.token}`;
  return { v, links };
}

/** A live portal link for the contact, made if needed (only when a drip uses it). */
async function portalLinkFor(customerId: string, companyId: string) {
  const p = (await db.customerPortal.findFirst({ where: { customerId, companyId, revokedAt: null } })) ?? (await db.customerPortal.create({ data: { customerId, companyId, token: randomToken() } }));
  return `${clientUrl()}/portal/${p.token}`;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** Email HTML: link keywords alone on a line become buttons; an unsubscribe line and an open-tracking image at the end. */
export function dripEmailHtml(body: string, links: Record<string, string>, extras: { unsubscribe: string; pixel?: string; color?: string }) {
  const color = extras.color ?? "#b91c1c";
  const keys = Object.keys(DRIP_BUTTONS).filter((k) => links[k]);
  const lines = body.split("\n").map((line) => {
    const alone = keys.find((k) => line.trim() === `{${k}}`);
    if (alone) return `<p style="margin:20px 0"><a href="${esc(links[alone]!)}" style="background:${color};color:#fff;padding:12px 20px;text-decoration:none;display:inline-block;font-weight:600">${esc(DRIP_BUTTONS[alone]!)}</a></p>`;
    let html = esc(line);
    for (const k of keys) html = html.split(`{${k}}`).join(`<a href="${esc(links[k]!)}">${esc(DRIP_BUTTONS[k]!)}</a>`);
    return html ? `<p style="margin:0 0 10px">${html}</p>` : "";
  });
  const foot = `<p style="margin:24px 0 0;font-size:12px;color:#6b7280">Don't want these emails? <a href="${esc(extras.unsubscribe)}" style="color:#6b7280">Unsubscribe</a></p>`;
  const img = extras.pixel ? `<img src="${esc(extras.pixel)}" width="1" height="1" alt="" style="display:block;border:0">` : "";
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#1f2937;max-width:600px">${lines.join("\n")}${foot}${img}</div>`;
}

const plainLinks = (text: string, links: Record<string, string>) => fillTemplate(text, links);

/** Sends one due drip. Returns "later" with a time when texting hours aren't open yet. */
async function sendOne(id: string, now: Date): Promise<{ status: "sent" | "skipped" | "failed" | "later"; note: string; dueAt?: Date }> {
  const s = await loadSend(id);
  if (!s) return { status: "skipped", note: "Gone" };
  const e = s.enrollment;
  if (e.status !== "active") return { status: "skipped", note: e.stoppedReason ?? "Drip stopped" };
  const company = await db.company.findUniqueOrThrow({ where: { id: e.companyId } });
  if (!autoOn(company, "drips")) return { status: "skipped", note: "Drips are switched off (Settings -> Automatic messages)" };
  if (!e.sequence.active) return { status: "skipped", note: "Sequence turned off" };
  if (!s.step.active) return { status: "skipped", note: "Drip turned off" };
  const place = await cardPlace(db, e);
  if (!place || !samePlace(e.sequence, place)) {
    await stopActive(db, e.dealId ? { dealId: e.dealId } : { jobId: e.jobId! }, "Left the stage");
    return { status: "skipped", note: "Left the stage" };
  }
  if (e.deal?.archivedAt) return { status: "skipped", note: "Deal archived" };
  if (s.step.method !== "email") {
    const allowed = textAllowedAt(now);
    if (allowed.getTime() > now.getTime()) return { status: "later", note: "Waiting for texting hours", dueAt: allowed };
  }

  const { v, links } = await valuesFor(s, company);
  const all = `${s.step.subject}\n${s.step.body}\n${s.step.smsBody}`;
  if (all.includes("{view-proposals-button}") || all.includes("{view-invoices-button}")) {
    const portal = await portalLinkFor(e.customerId, e.companyId);
    links["view-proposals-button"] = portal;
    links["view-invoices-button"] = portal;
  }
  const c = e.customer;
  const results: string[] = [];
  let sent = 0;
  const log = (channel: "email" | "sms", to: string, subject: string, body: string, error: string | null) =>
    db.outboundMessage.create({ data: { companyId: e.companyId, kind: "drip", recordId: s.id, jobId: e.jobId ?? e.deal?.jobId ?? null, customerId: c.id, channel, to, subject, body, sendAt: now, status: error ? "failed" : "sent", error, sentAt: error ? null : now } });

  if (s.step.method !== "sms") {
    const why = optOutReason(c, "email", "drip") ?? (c.email ? null : "no email address");
    if (why) results.push(`Email not sent: ${why}`);
    else {
      const subject = fillTemplate(s.step.subject, v);
      const filled = fillTemplate(s.step.body, v);
      const row = await log("email", c.email!, subject, plainLinks(filled, links), null);
      try {
        await sendEmailAs(company, {
          to: c.email!,
          subject,
          text: `${plainLinks(filled, links)}\n\nUnsubscribe: ${unsubscribeLink(c.id, e.companyId)}`,
          html: dripEmailHtml(filled, links, { unsubscribe: unsubscribeLink(c.id, e.companyId), pixel: `${clientUrl()}/o/${row.id}` }),
        });
        sent++;
        results.push("Emailed");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await db.outboundMessage.update({ where: { id: row.id }, data: { status: "failed", error: msg.slice(0, 500), sentAt: null } });
        if (!(err instanceof ValidationError)) console.error("[drip email]", s.id, err);
        results.push(`Email not sent: ${msg}`);
      }
    }
  }
  if (s.step.method !== "email") {
    const why = optOutReason(c, "sms", "drip") ?? (c.phone ? null : "no phone number");
    if (why) results.push(`Text not sent: ${why}`);
    else {
      let body = plainLinks(fillTemplate(s.step.smsBody, v), links);
      if (!/\bstop\b/i.test(body)) body = `${body} Reply STOP to opt out.`;
      try {
        await sendTextAs(company, { to: c.phone!, content: body });
        await log("sms", c.phone!, "", body, null);
        sent++;
        results.push("Texted");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await log("sms", c.phone!, "", body, msg.slice(0, 500));
        if (!(err instanceof ValidationError)) console.error("[drip text]", s.id, err);
        results.push(`Text not sent: ${msg}`);
      }
    }
  }
  const note = results.join(". ");
  if (sent) await recordActivity(db, SYSTEM(`Drip: ${e.sequence.name}`), { type: "drip_sent", dealId: e.dealId ?? undefined, jobId: e.jobId ?? undefined, customerId: c.id, body: `${s.step.name}: ${note}` });
  return { status: sent ? "sent" : "skipped", note };
}

/** Tick: sends every due drip once (each row is claimed, so parallel ticks never repeat one). */
export async function runDueDrips(now = new Date(), limit = 50) {
  const due = await db.dripSend.findMany({ where: { status: "pending", dueAt: { lte: now } }, orderBy: { dueAt: "asc" }, take: limit, select: { id: true, enrollmentId: true, attempts: true } });
  let done = 0;
  for (const d of due) {
    const claimed = await db.dripSend.updateMany({ where: { id: d.id, status: "pending" }, data: { status: "running", attempts: { increment: 1 } } });
    if (!claimed.count) continue;
    try {
      const r = await sendOne(d.id, now);
      if (r.status === "later") await db.dripSend.update({ where: { id: d.id }, data: { status: "pending", dueAt: r.dueAt!, note: r.note, attempts: { decrement: 1 } } });
      else await db.dripSend.update({ where: { id: d.id }, data: { status: r.status, note: r.note.slice(0, 500), sentAt: r.status === "sent" ? now : null } });
      done++;
    } catch (err) {
      const note = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      const skip = err instanceof Skip || err instanceof ValidationError || err instanceof NotFoundError;
      if (!skip) console.error("[drip]", d.id, err);
      const retry = !skip && d.attempts + 1 < 3;
      await db.dripSend.update({ where: { id: d.id }, data: retry ? { status: "pending", dueAt: new Date(now.getTime() + 10 * 60_000), note } : { status: skip ? "skipped" : "failed", note } });
    }
    if (!(await db.dripSend.count({ where: { enrollmentId: d.enrollmentId, status: { in: ["pending", "running"] } } }))) {
      await db.dripEnrollment.updateMany({ where: { id: d.enrollmentId, status: "active" }, data: { status: "completed" } });
    }
  }
  return done;
}

/** Owner: sends one drip now to the owner's own email / phone, with sample values. Goes through test mode like any other. */
export async function sendTestDrip(actor: Actor, companyId: string, stepId: string, to: { email?: string; phone?: string }) {
  owner(actor);
  const company = await remodel(actor, companyId);
  const step = await db.dripStep.findFirst({ where: { id: stepId, sequence: { companyId } } });
  if (!step) throw new NotFoundError("Drip not found");
  const v = sampleValues(company, actor);
  const links = Object.fromEntries(Object.keys(DRIP_BUTTONS).map((k) => [k, `${appUrl()}/drips`]));
  const out: string[] = [];
  if (step.method !== "sms") {
    if (!to.email) throw new ValidationError("Give an email address for the test");
    const body = fillTemplate(step.body, v);
    await sendEmailAs(company, { to: to.email, subject: `[Test] ${fillTemplate(step.subject, v)}`, text: plainLinks(body, links), html: dripEmailHtml(body, links, { unsubscribe: `${appUrl()}/drips` }) });
    out.push(`email to ${to.email}`);
  }
  if (step.method !== "email") {
    if (!to.phone) throw new ValidationError("Give a phone number for the test");
    await sendTextAs(company, { to: to.phone, content: `[Test] ${plainLinks(fillTemplate(step.smsBody, v), links)}` });
    out.push(`text to ${to.phone}`);
  }
  return `Test sent: ${out.join(" and ")}`;
}

export function sampleValues(company: { name: string; phone: string; website: string }, actor: Actor): Record<string, string> {
  const me = actor.kind === "user" ? actor.name : "Sam Salesperson";
  return {
    "first-name": "Jordan", "last-name": "Sample", "contact-name": "Jordan Sample", "customer-name": "Jordan Sample",
    "company-name": company.name, "company-phone": company.phone, "company-website": company.website,
    "salesperson-name": me, "salesperson-first-name": first(me), "salesperson-email": actor.kind === "user" ? actor.email : "sales@example.com", "salesperson-phone": company.phone,
    "project-manager-name": me, "project-manager-email": actor.kind === "user" ? actor.email : "pm@example.com", "project-manager-phone": company.phone,
    "deal-name": "Kitchen remodel", "deal-amount": "$24,500.00",
    "appointment-date": "Tuesday, May 6", "appointment-time": "10:00 AM", "appointment-start-time": "10:00 AM", "appointment-end-time": "11:00 AM", "appointment-location": "123 Main St, Cincinnati, OH 45202",
    "job-name": "Kitchen remodel", "job-number": "BRG-1001", "job-date": "Monday, June 2", "job-start-date": "Monday, June 2", "job-end-date": "Friday, June 20", "job-location": "123 Main St, Cincinnati, OH 45202",
  };
}

// ---- Opt-outs and the unsubscribe page ---------------------------------------------------------------

const sig = (customerId: string, companyId: string) => createHmac("sha256", process.env.AUTH_SECRET ?? "").update(`unsub:${customerId}:${companyId}`).digest("base64url").slice(0, 32);

/** The contact's own unsubscribe link (go.<host>/u/<customer>.<company>.<sig>). Never expires; nothing is stored. */
export function unsubscribeLink(customerId: string, companyId: string) {
  return `${clientUrl()}/u/${customerId}.${companyId}.${sig(customerId, companyId)}`;
}

function parseToken(token: string) {
  const [customerId, companyId, given] = token.split(".");
  if (!customerId || !companyId || !given) return null;
  const want = Buffer.from(sig(customerId, companyId));
  const got = Buffer.from(given);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  return { customerId, companyId };
}

/** What the unsubscribe page shows. Null for a bad link. */
export async function optOutsByToken(token: string) {
  const t = parseToken(token);
  if (!t) return null;
  const [customer, company] = await Promise.all([db.customer.findUnique({ where: { id: t.customerId } }), db.company.findUnique({ where: { id: t.companyId } })]);
  if (!customer || !company) return null;
  return { companyId: company.id, customerId: customer.id, companyName: company.name, firstName: first(customer.name), values: Object.fromEntries(OPT_OUTS.map((o) => [o.key, customer[o.key]])) as Record<OptOutKey, boolean> };
}

/** The customer saves their choices. Logged on the contact. */
export async function saveOptOutsByToken(token: string, values: Partial<Record<OptOutKey, boolean>>) {
  const t = parseToken(token);
  if (!t) throw new NotFoundError("This link isn't valid");
  const data = Object.fromEntries(OPT_OUTS.map((o) => [o.key, Boolean(values[o.key])]));
  await db.$transaction(async (tx) => {
    await tx.customer.update({ where: { id: t.customerId }, data });
    await recordActivity(tx, SYSTEM("Unsubscribe page"), { type: "opt_out_changed", customerId: t.customerId, body: `Customer changed their email/text preferences: ${describeOptOuts(data as Record<OptOutKey, boolean>)}` });
  });
}

export const describeOptOuts = (v: Record<OptOutKey, boolean>) => OPT_OUTS.filter((o) => v[o.key]).map((o) => o.label.replace("Opt out of ", "no ")).join(", ") || "gets everything";

/** The portal's three Email Settings switches, from the contact's opt-outs. */
export function emailChoicesOf(v: Record<OptOutKey, boolean>) {
  return { all: v.emailOptOut, job: v.remindersOff, marketing: v.dripsOff && v.blastsOff };
}

/** Saves the three Email Settings switches (texts stay as they were). */
export async function saveEmailChoicesByToken(token: string, c: { all: boolean; job: boolean; marketing: boolean }) {
  const now = await optOutsByToken(token);
  if (!now) throw new NotFoundError("This link isn't valid");
  await saveOptOutsByToken(token, { ...now.values, emailOptOut: c.all, remindersOff: c.job, dripsOff: c.marketing, blastsOff: c.marketing });
}

/** The unsubscribe link's token part, for pages that already know the customer. */
export const unsubscribeToken = (customerId: string, companyId: string) => `${customerId}.${companyId}.${sig(customerId, companyId)}`;

/** Office: the contact's opt-out switches (and email suppressed). */
export async function setOptOuts(actor: Actor, customerId: string, values: Partial<Record<OptOutKey | "emailSuppressed", boolean>>) {
  if (actor.kind !== "user" || (actor.role !== "owner" && actor.role !== "office")) throw new ForbiddenError("Office only");
  const c = await db.customer.findUnique({ where: { id: customerId } });
  if (!c) throw new NotFoundError("Customer not found");
  const keys = [...OPT_OUTS.map((o) => o.key), "emailSuppressed"] as const;
  const data = Object.fromEntries(keys.filter((k) => k in values).map((k) => [k, Boolean(values[k])]));
  await db.$transaction(async (tx) => {
    await tx.customer.update({ where: { id: customerId }, data });
    const after = { ...c, ...data } as Record<OptOutKey, boolean>;
    await recordActivity(tx, actor, { type: "opt_out_changed", customerId, body: `Opt-outs: ${describeOptOuts(after)}${(data.emailSuppressed ?? c.emailSuppressed) ? ", email suppressed" : ""}` });
  });
}

/** Open tracking: the email's image loaded. */
export async function markOpened(messageId: string, now = new Date()) {
  if (!/^[a-z0-9]{20,40}$/.test(messageId)) return;
  await db.outboundMessage.updateMany({ where: { id: messageId, kind: { in: ["drip", "blast"] }, openedAt: null }, data: { openedAt: now } });
}

/** Links a deal/job page offers for the drip panel. */
export const dripsPageLink = () => "/drips";
export { DEAL_STAGE_LABEL };
