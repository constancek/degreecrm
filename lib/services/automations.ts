// The owner's own automations: "when a card enters <stage>, do <actions>" on Degree's lead board, Bulldog's built-in
// sales board, or one of Bulldog's own pipelines.
//
// How it runs: every stage write calls `noteCardMoved(tx, card)` inside its transaction. When an active automation
// watches the card's new column, that writes a "card_moved" OutboxEvent; the outbox (right after the request, and every
// minute) calls `onCardMoved`, which schedules one AutomationRun per action (now + its wait). `runDueAutomations` (tick)
// does them. An action with a wait is skipped if the card has left the stage by then. Texts wait for 9 am-8 pm ET,
// Monday-Saturday. Automations moving cards can chain up to 3 deep, never further (no loops).

import { AsyncLocalStorage } from "node:async_hooks";
import { db, type Tx } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";
import { appUrl } from "@/lib/env";
import { STAGES } from "@/lib/stages";
import { DEAL_STAGE_LABEL, OPEN_DEAL_STAGES } from "@/lib/deal-stages";
import { actionsSchema, describeAction, fillTemplate, type AutomationAction, type TemplateValues } from "@/lib/automation-actions";
import { sendEmailAs, sendTextAs } from "./messaging";
import { getEmailClient } from "@/lib/integrations/email";
import { ForbiddenError, NotFoundError, SYSTEM, ValidationError, isOwner, type Actor } from "./actor";
import { recordActivity } from "./activity";
import { requireCompany } from "./companies";
import { customColumns } from "./pipeline-stages";
import { pipelineColumn, pipelineStageName } from "./pipelines";
import { enqueueDiscord, flushOutboxSoon } from "./outbox";

export type Card = { kind: "lead" | "deal"; id: string };
export type Board = "lead" | "deal" | "pipeline";
type Place = { companyId: string; board: Board; pipelineId: string | null; key: string };

const MAX_DEPTH = 3;
const chain = new AsyncLocalStorage<{ depth: number }>();
type Client = Tx | typeof db;

// ---- Where a card is -------------------------------------------------------------------

async function serviceCompanyId(c: Client) {
  return (await c.company.findFirst({ where: { kind: "service" }, select: { id: true } }))?.id ?? null;
}

export async function placeOf(c: Client, card: Card): Promise<Place | null> {
  if (card.kind === "lead") {
    const lead = await c.lead.findUnique({ where: { id: card.id }, select: { stage: true, customStageId: true } });
    const companyId = await serviceCompanyId(c);
    if (!lead || !companyId) return null;
    return { companyId, board: "lead", pipelineId: null, key: lead.customStageId ? `c:${lead.customStageId}` : lead.stage };
  }
  const deal = await c.deal.findUnique({ where: { id: card.id }, select: { companyId: true, stage: true, customStageId: true, pipelineId: true } });
  if (!deal) return null;
  if (deal.pipelineId) {
    const stages = await c.pipelineStage.findMany({ where: { pipelineId: deal.pipelineId }, orderBy: { sortOrder: "asc" }, select: { id: true, name: true, after: true, sortOrder: true } });
    return { companyId: deal.companyId, board: "pipeline", pipelineId: deal.pipelineId, key: pipelineColumn(deal, stages) };
  }
  return { companyId: deal.companyId, board: "deal", pipelineId: null, key: deal.customStageId ? `c:${deal.customStageId}` : deal.stage };
}

/** Call inside the transaction that changed a card's stage or column. Also starts / stops Bulldog drips (drips.ts). */
export async function noteCardMoved(tx: Client, card: Card) {
  const place = await placeOf(tx, card);
  if (!place) return;
  if (card.kind === "deal") await (await import("./drips")).dripCardMoved(tx, card);
  const watching = await tx.automation.count({ where: { companyId: place.companyId, board: place.board, pipelineId: place.pipelineId, stageKey: place.key, active: true } });
  if (!watching) return;
  const depth = chain.getStore()?.depth ?? 0;
  await tx.outboxEvent.create({ data: { channel: "card_moved", payload: { ...card, ...place, depth } as Prisma.InputJsonValue } });
}

/** Outbox handler: schedules the actions of every automation watching the column the card entered. */
export async function onCardMoved(payload: Card & Place & { depth: number }, now = new Date()) {
  if (payload.depth >= MAX_DEPTH) {
    console.warn("[automations] chain stopped at depth", payload.depth, payload);
    return 0;
  }
  const autos = await db.automation.findMany({ where: { companyId: payload.companyId, board: payload.board, pipelineId: payload.pipelineId, stageKey: payload.key, active: true } });
  let n = 0;
  for (const a of autos) {
    const parsed = actionsSchema.safeParse(a.actions);
    if (!parsed.success) continue;
    await db.automationRun.createMany({
      data: parsed.data.map((act, i) => ({
        automationId: a.id,
        leadId: payload.kind === "lead" ? payload.id : null,
        dealId: payload.kind === "deal" ? payload.id : null,
        actionIndex: i,
        dueAt: new Date(now.getTime() + act.delayMinutes * 60_000),
        depth: payload.depth,
      })),
    });
    n += parsed.data.length;
  }
  if (n) await runDueAutomations(now);
  return n;
}

// ---- Running actions ---------------------------------------------------------------------

/** Texts go out 9 am–8 pm Eastern, Monday–Saturday (same rule as the drip texts). */
export function textAllowedAt(d: Date): Date {
  let t = new Date(d);
  const parts = (x: Date) => {
    const p = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short", hour: "numeric", hour12: false }).formatToParts(x);
    return { weekday: p.find((q) => q.type === "weekday")!.value, hour: Number(p.find((q) => q.type === "hour")!.value) % 24 };
  };
  for (let i = 0; i < 24 * 8; i++) {
    const { weekday, hour } = parts(t);
    if (weekday !== "Sun" && hour >= 9 && hour < 20) return t;
    t = new Date(Math.ceil((t.getTime() + 1) / 3_600_000) * 3_600_000);
  }
  return t;
}

class Skip extends Error {}

async function cardFacts(card: Card) {
  if (card.kind === "lead") {
    const l = await db.lead.findUnique({ where: { id: card.id }, include: { customer: true, property: true, customStage: { select: { name: true, after: true, pipelineId: true } } } });
    if (!l) return null;
    const company = await db.company.findFirst({ where: { kind: "service" } });
    return {
      companyId: company!.id,
      companyName: company!.name,
      textFrom: null as string | null,
      customer: l.customer,
      title: l.title,
      stage: l.customStage?.name ?? STAGES.find((s) => s.id === l.stage)?.label ?? l.stage,
      address: l.property ? [l.property.street, l.property.city].filter(Boolean).join(", ") : "",
      link: `${appUrl()}/leads/${l.id}`,
    };
  }
  const d = await db.deal.findUnique({ where: { id: card.id }, include: { customer: true, property: true, company: true, customStage: { select: { name: true, after: true, pipelineId: true } } } });
  if (!d) return null;
  return {
    companyId: d.companyId,
    companyName: d.company.name,
    textFrom: d.company.textFrom,
    customer: d.customer,
    title: d.title,
    stage: d.customStage ? (d.customStage.pipelineId ? pipelineStageName(d.customStage.after) : d.customStage.name) : DEAL_STAGE_LABEL[d.stage],
    address: d.property ? [d.property.street, d.property.city].filter(Boolean).join(", ") : "",
    link: `${appUrl()}/sales/${d.id}`,
  };
}

async function runOne(run: { id: string; automationId: string; leadId: string | null; dealId: string | null; actionIndex: number; depth: number }, now: Date): Promise<{ status: "done" | "skipped" | "later"; note: string; dueAt?: Date }> {
  const a = await db.automation.findUnique({ where: { id: run.automationId } });
  if (!a || !a.active) return { status: "skipped", note: "Automation turned off" };
  const parsed = actionsSchema.safeParse(a.actions);
  const action = parsed.success ? parsed.data[run.actionIndex] : undefined;
  if (!action) return { status: "skipped", note: "That action was removed" };
  const card: Card = run.leadId ? { kind: "lead", id: run.leadId } : { kind: "deal", id: run.dealId! };
  const facts = await cardFacts(card);
  if (!facts) return { status: "skipped", note: "The card was deleted" };
  if (action.delayMinutes > 0) {
    const place = await placeOf(db, card);
    if (!place || place.board !== a.board || place.pipelineId !== a.pipelineId || place.key !== a.stageKey) return { status: "skipped", note: "The card left the stage before the wait was over" };
  }
  const actor = SYSTEM(`Automation: ${a.name}`);
  const values: TemplateValues = {
    first_name: facts.customer.name.split(" ")[0] ?? "",
    customer_name: facts.customer.name,
    title: facts.title,
    stage: facts.stage,
    company: facts.companyName,
    address: facts.address,
  };
  const on = card.kind === "lead" ? { leadId: card.id } : { dealId: card.id };
  const log = (body: string) => recordActivity(db, actor, { type: "automation", ...on, customerId: facts.customer.id, body: `${a.name}: ${body}` });

  return chain.run({ depth: run.depth + 1 }, async () => {
    switch (action.type) {
      case "text_customer": {
        const allowed = textAllowedAt(now);
        if (allowed.getTime() > now.getTime()) return { status: "later" as const, note: "Waiting for texting hours", dueAt: allowed };
        let body = fillTemplate(action.message, values);
        if (!/\bstop\b/i.test(body)) body = `${body} Reply STOP to opt out.`;
        if (card.kind === "lead") {
          const { sendCustomerText } = await import("./messages");
          const res = await sendCustomerText(actor, { customerId: facts.customer.id, leadId: card.id, body });
          if (!res.ok) throw new Skip(`Text not sent: ${res.reason}`);
        } else {
          if (!facts.customer.phone) throw new Skip("Text not sent: no phone number");
          if (facts.customer.smsOptOut) throw new Skip("Text not sent: customer opted out of texts");
          try {
            await sendTextAs(facts.companyId, { to: facts.customer.phone, content: body });
          } catch (e) {
            if (e instanceof ValidationError) throw new Skip(`Text not sent: ${e.message}`);
            throw e;
          }
        }
        await log(`texted ${facts.customer.name}: ${body}`);
        return { status: "done" as const, note: "Texted" };
      }
      case "email_customer": {
        if (!facts.customer.email) throw new Skip("Email not sent: no email address");
        const subject = fillTemplate(action.subject, values);
        try {
          await sendEmailAs(facts.companyId, { to: facts.customer.email, subject, text: fillTemplate(action.message, values) });
        } catch (e) {
          if (e instanceof ValidationError) throw new Skip(`Email not sent: ${e.message}`);
          throw e;
        }
        await log(`emailed ${facts.customer.name}: ${subject}`);
        return { status: "done" as const, note: "Emailed" };
      }
      case "alert_team": {
        const message = fillTemplate(action.message, values);
        const sent: string[] = [];
        if (action.bell) {
          await recordActivity(db, actor, { type: "automation_alert", ...on, customerId: facts.customer.id, body: `${a.name}: ${message}` });
          sent.push("bell");
        }
        if (action.discord && card.kind === "lead") {
          await db.$transaction((tx) => enqueueDiscord(tx, { content: `**${a.name}**: ${message}\n${facts.link}` }));
          await flushOutboxSoon();
          sent.push("Discord");
        }
        if (action.emailUserIds.length) {
          const client = getEmailClient();
          const people = await db.user.findMany({ where: { id: { in: action.emailUserIds }, active: true }, select: { email: true } });
          if (client) for (const p of people) await client.send({ to: p.email, subject: `${a.name}: ${facts.title}`, text: `${message}\n\n${facts.link}` });
          if (client && people.length) sent.push(`email to ${people.length}`);
        }
        return { status: "done" as const, note: `Alerted (${sent.join(", ") || "nobody"})` };
      }
      case "create_task": {
        const { saveTask } = await import("./tasks");
        const dueOn = action.dueInDays === null ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date(now.getTime() + action.dueInDays * 86_400_000));
        await saveTask(actor, facts.companyId, null, {
          title: fillTemplate(action.title, values),
          notes: card.kind === "lead" ? `About lead: ${facts.title}\n${facts.link}` : "",
          dueOn,
          assignedToId: action.assignedToId,
          dealId: card.kind === "deal" ? card.id : null,
        });
        return { status: "done" as const, note: "Task created" };
      }
      case "move_stage": {
        if (card.kind === "lead") {
          const L = await import("./leads");
          if (action.to.startsWith("c:")) await L.moveLeadToCustomStage(actor, card.id, action.to.slice(2));
          else await L.changeStage(actor, card.id, action.to as never);
        } else {
          const D = await import("./deals");
          if (action.to.startsWith("c:")) await D.moveDealToCustomStage(actor, card.id, action.to.slice(2));
          else await D.moveDeal(actor, card.id, action.to as never);
        }
        return { status: "done" as const, note: "Moved" };
      }
      case "add_label": {
        const J = await import("./job-extras");
        if (card.kind === "lead") await J.setLeadLabel(actor, card.id, action.labelId, true);
        else await J.setDealLabel(actor, card.id, action.labelId, true);
        return { status: "done" as const, note: "Label added" };
      }
    }
  });
}

/** Tick (and right after a trigger): does every due action. Each run is claimed once, so parallel ticks never repeat one. */
export async function runDueAutomations(now = new Date(), limit = 50) {
  const due = await db.automationRun.findMany({ where: { status: "pending", dueAt: { lte: now } }, orderBy: { dueAt: "asc" }, take: limit });
  let done = 0;
  for (const run of due) {
    const claimed = await db.automationRun.updateMany({ where: { id: run.id, status: "pending" }, data: { status: "running", attempts: { increment: 1 } } });
    if (!claimed.count) continue;
    try {
      const r = await runOne(run, now);
      if (r.status === "later") await db.automationRun.update({ where: { id: run.id }, data: { status: "pending", dueAt: r.dueAt!, note: r.note, attempts: { decrement: 1 } } });
      else await db.automationRun.update({ where: { id: run.id }, data: { status: r.status, note: r.note, doneAt: now } });
      done++;
    } catch (err) {
      const skip = err instanceof Skip || err instanceof ValidationError || err instanceof NotFoundError || err instanceof ForbiddenError;
      const note = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      if (!skip) console.error("[automation run]", run.id, err);
      const retry = !skip && run.attempts + 1 < 3;
      await db.automationRun.update({
        where: { id: run.id },
        data: retry ? { status: "pending", dueAt: new Date(now.getTime() + 10 * 60_000), note } : { status: skip ? "skipped" : "failed", note, doneAt: now },
      });
    }
  }
  return done;
}

// ---- Setting them up (owner; UI and MCP) ---------------------------------------------------

export type StageChoice = { key: string; label: string };
export type TriggerBoard = { board: Board; pipelineId: string | null; name: string; stages: StageChoice[] };

/** The boards a company's automations can watch, each with its stages (and Won for Bulldog). */
export async function triggerBoards(actor: Actor, companyId: string): Promise<TriggerBoard[]> {
  requireCompany(actor, companyId);
  const company = await db.company.findUniqueOrThrow({ where: { id: companyId }, select: { kind: true } });
  if (company.kind === "service") {
    const custom = await customColumns(companyId, "lead");
    const stages = STAGES.flatMap((s) => [{ key: s.id as string, label: s.label }, ...custom.filter((c) => c.after === s.id).map((c) => ({ key: `c:${c.id}`, label: c.name }))]);
    return [{ board: "lead", pipelineId: null, name: "Lead pipeline", stages }];
  }
  const custom = await customColumns(companyId, "deal");
  const main = OPEN_DEAL_STAGES.flatMap((s) => [{ key: s as string, label: DEAL_STAGE_LABEL[s] }, ...custom.filter((c) => c.after === s).map((c) => ({ key: `c:${c.id}`, label: c.name }))]);
  const pipelines = await db.pipeline.findMany({ where: { companyId, archived: false }, orderBy: { sortOrder: "asc" }, include: { stages: { orderBy: { sortOrder: "asc" } } } });
  return [
    { board: "deal", pipelineId: null, name: "Sales pipeline", stages: [...main, { key: "won", label: "Won (became a job)" }] },
    ...pipelines.map((p) => ({ board: "pipeline" as const, pipelineId: p.id, name: p.name, stages: [...p.stages.map((s) => ({ key: `c:${s.id}`, label: pipelineStageName(s.after) })), { key: "won", label: "Won (became a job)" }] })),
  ];
}

export type AutomationInput = { name: string; active?: boolean; board: Board; pipelineId?: string | null; stageKey: string; actions: unknown };

/** Creates or replaces an automation. Owner only. Returns warnings (things that would stop it working) alongside. */
export async function saveAutomation(actor: Actor, companyId: string, id: string | null, raw: AutomationInput, via: "web" | "mcp" = "web") {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change automations");
  requireCompany(actor, companyId);
  const name = String(raw.name ?? "").trim();
  if (!name || name.length > 100) throw new ValidationError("Name the automation (up to 100 characters)");
  const boards = await triggerBoards(actor, companyId);
  const board = boards.find((b) => b.board === raw.board && b.pipelineId === (raw.pipelineId ?? null));
  if (!board) throw new ValidationError("Pick a pipeline this company has");
  const trigger = board.stages.find((s) => s.key === raw.stageKey);
  if (!trigger) throw new ValidationError("Pick a stage on that pipeline");
  const actions = actionsSchema.parse(raw.actions);

  const company = await db.company.findUniqueOrThrow({ where: { id: companyId } });
  const people = await db.user.findMany({ where: { active: true }, select: { id: true, role: true, companyIds: true } });
  const inCompany = (uid: string) => people.some((p) => p.id === uid && (p.role === "owner" || p.companyIds.includes(companyId)));
  for (const act of actions) {
    if (act.type === "move_stage") {
      if (act.to === "won") throw new ValidationError("Automations can't mark a deal Won; that makes a job. Use Won on the deal.");
      if (act.to === raw.stageKey) throw new ValidationError("A card can't be moved to the stage that started the automation");
      if (!board.stages.some((s) => s.key === act.to)) throw new ValidationError(`"Move the card" needs a stage on the same pipeline (${board.name})`);
    }
    if (act.type === "add_label" && !(await db.jobLabel.findFirst({ where: { id: act.labelId, companyId } }))) throw new ValidationError("Pick one of this company's labels");
    if (act.type === "create_task" && act.assignedToId && !inCompany(act.assignedToId)) throw new ValidationError("Pick someone who works for this company for the task");
    if (act.type === "alert_team") {
      for (const u of act.emailUserIds) if (!inCompany(u)) throw new ValidationError("Only people who work for this company can get alert emails");
      if (act.discord && raw.board !== "lead") throw new ValidationError("Discord alerts go to Degree's channel, so they're for the lead pipeline only");
      if (!act.bell && !act.discord && !act.emailUserIds.length) throw new ValidationError("Choose how to alert the team (bell, Discord or email)");
    }
  }
  const warnings = warningsFor(actions, company);
  const data = { name, active: raw.active ?? true, board: raw.board, pipelineId: raw.pipelineId ?? null, stageKey: raw.stageKey, actions: actions as Prisma.InputJsonValue };
  let row;
  if (id) {
    const old = await db.automation.findFirst({ where: { id, companyId } });
    if (!old) throw new NotFoundError("Automation not found");
    row = await db.automation.update({ where: { id }, data });
  } else {
    if ((await db.automation.count({ where: { companyId } })) >= 100) throw new ValidationError("Up to 100 automations per company");
    row = await db.automation.create({ data: { ...data, companyId, createdVia: via, createdBy: actor.kind === "user" ? actor.name : actor.label } });
  }
  return { automation: row, warnings };
}

/** Things that would stop an automation's actions from working (shown in Settings and returned to MCP). */
function warningsFor(actions: AutomationAction[], company: { kind: string; shortName: string; textFrom: string | null }) {
  const out = new Set<string>();
  for (const act of actions) {
    if (act.type === "text_customer" && company.kind === "remodel" && !company.textFrom) out.add(`${company.shortName} has no texting number yet (Settings -> Crew paperwork), so its texts will be skipped until one is added`);
    if ((act.type === "email_customer" || (act.type === "alert_team" && act.emailUserIds.length)) && !getEmailClient()) out.add("Email isn't set up on this server, so email actions will be skipped");
  }
  return [...out];
}

export async function setAutomationActive(actor: Actor, companyId: string, id: string, active: boolean) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can change automations");
  requireCompany(actor, companyId);
  const res = await db.automation.updateMany({ where: { id, companyId }, data: { active } });
  if (!res.count) throw new NotFoundError("Automation not found");
}

/** Deletes it and any actions still waiting. */
export async function deleteAutomation(actor: Actor, companyId: string, id: string) {
  if (!isOwner(actor)) throw new ForbiddenError("Only the owner can delete automations");
  requireCompany(actor, companyId);
  const res = await db.automation.deleteMany({ where: { id, companyId } });
  if (!res.count) throw new NotFoundError("Automation not found");
}

/** Every automation of a company, described in plain words, with its latest runs. */
export async function listAutomations(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const [company, rows, boards, users, labels] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: companyId }, select: { kind: true, shortName: true, textFrom: true } }),
    db.automation.findMany({ where: { companyId }, orderBy: [{ active: "desc" }, { name: "asc" }], include: { runs: { orderBy: { createdAt: "desc" }, take: 10 } } }),
    triggerBoards(actor, companyId),
    db.user.findMany({ select: { id: true, name: true } }),
    db.jobLabel.findMany({ where: { companyId }, select: { id: true, name: true } }),
  ]);
  return rows.map((a) => {
    const board = boards.find((b) => b.board === a.board && b.pipelineId === a.pipelineId);
    const stageName = (k: string) => board?.stages.find((s) => s.key === k)?.label ?? "a stage that no longer exists";
    const parsed = actionsSchema.safeParse(a.actions);
    const actions: AutomationAction[] = parsed.success ? parsed.data : [];
    return {
      id: a.id,
      name: a.name,
      active: a.active,
      board: a.board as Board,
      pipelineId: a.pipelineId,
      stageKey: a.stageKey,
      actions,
      createdVia: a.createdVia,
      createdBy: a.createdBy,
      trigger: `When a card enters ${stageName(a.stageKey)} on ${board?.name ?? "a removed pipeline"}`,
      steps: actions.map((x) =>
        describeAction(x, { stage: stageName, user: (id) => users.find((u) => u.id === id)?.name ?? "someone", label: (id) => labels.find((l) => l.id === id)?.name ?? "a removed label" }),
      ),
      warnings: a.active ? warningsFor(actions, company) : [],
      runs: a.runs.map((r) => ({ at: r.doneAt ?? r.dueAt, status: r.status, note: r.note, action: r.actionIndex, leadId: r.leadId, dealId: r.dealId })),
    };
  });
}
export type AutomationView = Awaited<ReturnType<typeof listAutomations>>[number];

/** Everything the automation editor needs for one company: its boards, labels, people and automations. */
export async function automationEditorData(actor: Actor, companyId: string) {
  requireCompany(actor, companyId);
  const [automations, boards, labels, people] = await Promise.all([
    listAutomations(actor, companyId),
    triggerBoards(actor, companyId),
    db.jobLabel.findMany({ where: { companyId }, select: { id: true, name: true }, orderBy: { sortOrder: "asc" } }),
    db.user.findMany({ where: { active: true }, select: { id: true, name: true, role: true, companyIds: true }, orderBy: { name: "asc" } }),
  ]);
  const users = people.filter((p) => p.role === "owner" || p.companyIds.includes(companyId)).map((p) => ({ id: p.id, name: p.name }));
  return { automations, boards, labels, users };
}
