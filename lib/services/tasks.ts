// To-dos for the office (DripJobs "Tasks"): a title, an optional due day, who it's for, and what it's about (a deal, a job
// or a customer). A reminder list only: nothing is texted or emailed.

import { z } from "zod";
import { db } from "@/lib/db";
import { NotFoundError, ValidationError, canWorkIn, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { requireCompany } from "./companies";

const nameOf = (a: Actor) => (a.kind === "user" ? a.name : a.label);
const YMD = /^\d{4}-\d{2}-\d{2}$/;

const taskInput = z.object({
  title: z.string().trim().min(1, "Say what needs doing").max(200),
  notes: z.string().trim().max(5000).default(""),
  dueOn: z.union([z.literal(""), z.string().regex(YMD, "Pick a date")]).default(""),
  assignedToId: z.string().nullable().default(null),
  dealId: z.string().nullable().default(null),
  jobId: z.string().nullable().default(null),
});
export type TaskInput = z.input<typeof taskInput>;

const include = {
  assignedTo: { select: { id: true, name: true } },
  deal: { select: { id: true, title: true } },
  job: { select: { id: true, number: true, title: true } },
  customer: { select: { id: true, name: true } },
} as const;

async function loadTask(actor: Actor, id: string) {
  const t = await db.task.findUnique({ where: { id } });
  if (!t || !canWorkIn(actor, t.companyId)) throw new NotFoundError("Task not found");
  return t;
}

/** Checks the person and the record belong to the company; returns the customer the task is about. */
async function check(companyId: string, input: z.output<typeof taskInput>) {
  if (input.assignedToId) {
    const u = await db.user.findUnique({ where: { id: input.assignedToId } });
    if (!u || !u.active || (u.role !== "owner" && !u.companyIds.includes(companyId))) throw new ValidationError("Pick someone who works for this company");
  }
  let customerId: string | null = null;
  if (input.dealId) {
    const d = await db.deal.findUnique({ where: { id: input.dealId } });
    if (!d || d.companyId !== companyId) throw new NotFoundError("Deal not found");
    customerId = d.customerId;
  }
  if (input.jobId) {
    const j = await db.job.findUnique({ where: { id: input.jobId } });
    if (!j || j.companyId !== companyId) throw new NotFoundError("Job not found");
    customerId = j.customerId;
  }
  return customerId;
}

export async function saveTask(actor: Actor, companyId: string, taskId: string | null, raw: TaskInput) {
  requireCompany(actor, companyId);
  const input = taskInput.parse(raw);
  if (taskId) {
    const t = await loadTask(actor, taskId);
    if (t.companyId !== companyId) throw new NotFoundError("Task not found");
    // The record it's about doesn't change on edit.
    input.dealId = t.dealId;
    input.jobId = t.jobId;
  }
  const customerId = await check(companyId, input);
  const data = { title: input.title, notes: input.notes, dueOn: input.dueOn || null, assignedToId: input.assignedToId };
  return db.$transaction(async (tx) => {
    const t = taskId
      ? await tx.task.update({ where: { id: taskId }, data })
      : await tx.task.create({ data: { ...data, companyId, dealId: input.dealId, jobId: input.jobId, customerId, createdByName: nameOf(actor) } });
    if (!taskId && (t.dealId || t.jobId)) await recordActivity(tx, actor, { type: "task_added", dealId: t.dealId, jobId: t.jobId, customerId, body: `Task: ${t.title}${t.dueOn ? ` (due ${t.dueOn})` : ""}` });
    return t;
  });
}

export async function setTaskDone(actor: Actor, taskId: string, done: boolean) {
  const t = await loadTask(actor, taskId);
  await db.$transaction(async (tx) => {
    await tx.task.update({ where: { id: taskId }, data: done ? { doneAt: new Date(), doneByName: nameOf(actor) } : { doneAt: null, doneByName: "" } });
    if (done && (t.dealId || t.jobId)) await recordActivity(tx, actor, { type: "task_done", dealId: t.dealId, jobId: t.jobId, customerId: t.customerId, body: `Task done: ${t.title}` });
  });
  return t;
}

export async function deleteTask(actor: Actor, taskId: string) {
  const t = await loadTask(actor, taskId);
  await db.task.delete({ where: { id: taskId } });
  return t;
}

/** The Tasks page. "mine" = assigned to the viewer (or to nobody, so they don't get lost). */
export async function taskList(actor: Actor, companyId: string, opts: { who: "mine" | "all"; status: "open" | "done" }) {
  requireCompany(actor, companyId);
  const me = actor.kind === "user" ? actor.id : null;
  return db.task.findMany({
    where: {
      companyId,
      doneAt: opts.status === "open" ? null : { not: null },
      ...(opts.who === "mine" ? { OR: [{ assignedToId: me }, { assignedToId: null }] } : {}),
    },
    include,
    orderBy: opts.status === "open" ? [{ dueOn: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] : [{ doneAt: "desc" }],
    take: 500,
  });
}
export type TaskRow = Awaited<ReturnType<typeof taskList>>[number];

/** Open tasks first (by due day), then the done ones. */
export async function tasksFor(actor: Actor, where: { dealId: string } | { jobId: string }) {
  const rows = await db.task.findMany({ where, include, orderBy: [{ doneAt: { sort: "desc", nulls: "first" } }, { dueOn: { sort: "asc", nulls: "last" } }, { createdAt: "asc" }] });
  return rows.filter((t) => canWorkIn(actor, t.companyId));
}

/** Open tasks due today or earlier for this person (home page). */
export async function dueTaskCount(actor: Actor, companyId: string, today: string) {
  if (actor.kind !== "user") return 0;
  return db.task.count({ where: { companyId, doneAt: null, dueOn: { lte: today }, OR: [{ assignedToId: actor.id }, { assignedToId: null }] } });
}

/** What a new task on the Tasks page can be about: open deals and live jobs. */
export async function taskRecords(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const [deals, jobs] = await Promise.all([
    db.deal.findMany({ where: { companyId, stage: { notIn: ["won", "rejected"] } }, select: { id: true, title: true }, orderBy: { updatedAt: "desc" }, take: 300 }),
    db.job.findMany({ where: { companyId, status: { notIn: ["completed", "cancelled"] } }, select: { id: true, number: true, title: true }, orderBy: { createdAt: "desc" }, take: 300 }),
  ]);
  return [...deals.map((d) => ({ value: `deal:${d.id}`, label: `Deal: ${d.title}` })), ...jobs.map((j) => ({ value: `job:${j.id}`, label: `Job ${j.number}: ${j.title}` }))];
}
