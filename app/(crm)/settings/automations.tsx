"use client";

import { useState } from "react";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { ACTION_LABEL, TEMPLATE_FIELDS, type ActionType, type AutomationAction } from "@/lib/automation-actions";
import type { AutomationView, TriggerBoard } from "@/lib/services/automations";
import { formatDateTime } from "@/lib/format";
import { deleteAutomationAction, saveAutomationAction, setAutomationActiveAction } from "./workflow-actions";

type Person = { id: string; name: string };
type Ctx = { boards: TriggerBoard[]; users: Person[]; labels: Person[] };
type Row = AutomationAction & { unit: Unit };
type Unit = "minutes" | "hours" | "days";
const UNIT_MIN: Record<Unit, number> = { minutes: 1, hours: 60, days: 1440 };

const triggerValue = (b: { board: string; pipelineId: string | null }, key: string) => `${b.board}|${b.pipelineId ?? ""}|${key}`;
const unitOf = (m: number): Unit => (m && m % 1440 === 0 ? "days" : m && m % 60 === 0 ? "hours" : m ? "minutes" : "days");

function blank(type: ActionType): AutomationAction {
  switch (type) {
    case "text_customer":
      return { type, delayMinutes: 0, message: "" };
    case "email_customer":
      return { type, delayMinutes: 0, subject: "", message: "" };
    case "alert_team":
      return { type, delayMinutes: 0, message: "", bell: true, discord: false, emailUserIds: [] };
    case "create_task":
      return { type, delayMinutes: 0, title: "", assignedToId: null, dueInDays: null };
    case "move_stage":
      return { type, delayMinutes: 0, to: "" };
    case "add_label":
      return { type, delayMinutes: 0, labelId: "" };
  }
}

function ActionRow({ a, i, count, ctx, board, onChange, onMove, onRemove }: { a: Row; i: number; count: number; ctx: Ctx; board: TriggerBoard | undefined; onChange: (r: Row) => void; onMove: (d: -1 | 1) => void; onRemove: () => void }) {
  const n = i + 1;
  const patch = (p: Partial<AutomationAction> & { unit?: Unit }) => onChange({ ...a, ...p } as Row);
  return (
    <li className="space-y-2 border border-gray-200 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="min-w-44 flex-1">
          <span className="text-xs text-gray-600">Step {n}</span>
          <select className="input" aria-label={`Step ${n} action`} value={a.type} onChange={(e) => onChange({ ...blank(e.target.value as ActionType), delayMinutes: a.delayMinutes, unit: a.unit } as Row)}>
            {(Object.keys(ACTION_LABEL) as ActionType[]).map((t) => (
              <option key={t} value={t}>
                {ACTION_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
        <label className="w-24">
          <span className="text-xs text-gray-600">Wait</span>
          <input
            className="input"
            type="number"
            min={0}
            aria-label={`Step ${n} wait`}
            value={a.delayMinutes / UNIT_MIN[a.unit]}
            onChange={(e) => patch({ delayMinutes: Math.max(0, Math.round(Number(e.target.value) || 0)) * UNIT_MIN[a.unit] })}
          />
        </label>
        <label className="w-28">
          <span className="sr-only">Wait unit</span>
          <select className="input" aria-label={`Step ${n} wait unit`} value={a.unit} onChange={(e) => patch({ unit: e.target.value as Unit, delayMinutes: (a.delayMinutes / UNIT_MIN[a.unit]) * UNIT_MIN[e.target.value as Unit] })}>
            <option value="minutes">minutes</option>
            <option value="hours">hours</option>
            <option value="days">days</option>
          </select>
        </label>
        <span className="flex gap-1">
          <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={i === 0} aria-label={`Move step ${n} up`} onClick={() => onMove(-1)}>
            ↑
          </button>
          <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={i === count - 1} aria-label={`Move step ${n} down`} onClick={() => onMove(1)}>
            ↓
          </button>
          <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={count === 1} aria-label={`Remove step ${n}`} onClick={onRemove}>
            Remove
          </button>
        </span>
      </div>

      {a.type === "text_customer" && (
        <textarea className="input" rows={3} maxLength={1200} required aria-label={`Step ${n} text`} placeholder="Hi {first_name}, …" value={a.message} onChange={(e) => patch({ message: e.target.value })} />
      )}
      {a.type === "email_customer" && (
        <>
          <input className="input" maxLength={200} required aria-label={`Step ${n} subject`} placeholder="Subject" value={a.subject} onChange={(e) => patch({ subject: e.target.value })} />
          <textarea className="input" rows={4} required aria-label={`Step ${n} email`} placeholder="Hi {first_name}, …" value={a.message} onChange={(e) => patch({ message: e.target.value })} />
        </>
      )}
      {a.type === "alert_team" && (
        <>
          <input className="input" maxLength={1000} required aria-label={`Step ${n} alert`} placeholder="e.g. {customer_name} is ready for a call" value={a.message} onChange={(e) => patch({ message: e.target.value })} />
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={a.bell} onChange={(e) => patch({ bell: e.target.checked })} /> Bell (Alerts)
            </label>
            {board?.board === "lead" && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={a.discord} onChange={(e) => patch({ discord: e.target.checked })} /> Discord
              </label>
            )}
          </div>
          {ctx.users.length > 0 && (
            <fieldset className="text-sm">
              <legend className="text-xs text-gray-600">Also email</legend>
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {ctx.users.map((u) => (
                  <label key={u.id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={a.emailUserIds.includes(u.id)}
                      onChange={(e) => patch({ emailUserIds: e.target.checked ? [...a.emailUserIds, u.id] : a.emailUserIds.filter((x) => x !== u.id) })}
                    />
                    {u.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
        </>
      )}
      {a.type === "create_task" && (
        <div className="grid gap-2 sm:grid-cols-3">
          <input className="input sm:col-span-3" maxLength={200} required aria-label={`Step ${n} task title`} placeholder="e.g. Call {first_name}" value={a.title} onChange={(e) => patch({ title: e.target.value })} />
          <label>
            <span className="text-xs text-gray-600">For</span>
            <select className="input" aria-label={`Step ${n} task for`} value={a.assignedToId ?? ""} onChange={(e) => patch({ assignedToId: e.target.value || null })}>
              <option value="">Anyone</option>
              {ctx.users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="text-xs text-gray-600">Due in (days, blank = no date)</span>
            <input
              className="input"
              type="number"
              min={0}
              max={365}
              aria-label={`Step ${n} due in days`}
              value={a.dueInDays ?? ""}
              onChange={(e) => patch({ dueInDays: e.target.value === "" ? null : Math.max(0, Math.round(Number(e.target.value))) })}
            />
          </label>
        </div>
      )}
      {a.type === "move_stage" && (
        <select className="input" required aria-label={`Step ${n} move to`} value={a.to} onChange={(e) => patch({ to: e.target.value })}>
          <option value="">Pick a stage…</option>
          {board?.stages
            .filter((s) => s.key !== "won")
            .map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
        </select>
      )}
      {a.type === "add_label" &&
        (ctx.labels.length ? (
          <select className="input" required aria-label={`Step ${n} label`} value={a.labelId} onChange={(e) => patch({ labelId: e.target.value })}>
            <option value="">Pick a label…</option>
            {ctx.labels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        ) : (
          <p className="text-sm text-gray-600">This company has no card labels yet (Settings → Card labels).</p>
        ))}
    </li>
  );
}

function Fields({ a, ctx, start }: { a?: AutomationView; ctx: Ctx; start?: { pipelineId: string | null } }) {
  const first = (start && ctx.boards.find((b) => b.pipelineId === start.pipelineId)) || ctx.boards[0]!;
  const [trigger, setTrigger] = useState(a ? triggerValue(a, a.stageKey) : triggerValue(first, first.stages[0]!.key));
  const [rows, setRows] = useState<Row[]>(a ? a.actions.map((x) => ({ ...x, unit: unitOf(x.delayMinutes) })) : [{ ...blank("alert_team"), unit: "days" } as Row]);
  const board = ctx.boards.find((b) => trigger.startsWith(`${b.board}|${b.pipelineId ?? ""}|`));
  const actions = rows.map((r) => Object.fromEntries(Object.entries(r).filter(([k]) => k !== "unit")));
  return (
    <div className="space-y-4">
      <label className="block">
        <span className="label">Name</span>
        <input name="name" className="input" required maxLength={100} defaultValue={a?.name} placeholder="e.g. Proposal follow-up" />
      </label>
      <label className="block">
        <span className="label">When a card enters</span>
        <select name="trigger" className="input" value={trigger} onChange={(e) => setTrigger(e.target.value)}>
          {ctx.boards.map((b) => (
            <optgroup key={`${b.board}${b.pipelineId}`} label={b.name}>
              {b.stages.map((s) => (
                <option key={s.key} value={triggerValue(b, s.key)}>
                  {s.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <fieldset>
        <legend className="label">Do this</legend>
        <input type="hidden" name="actions" value={JSON.stringify(actions)} />
        <ol className="space-y-2">
          {rows.map((r, i) => (
            <ActionRow
              key={i}
              a={r}
              i={i}
              count={rows.length}
              ctx={ctx}
              board={board}
              onChange={(next) => setRows((x) => x.map((y, j) => (j === i ? next : y)))}
              onMove={(d) =>
                setRows((x) => {
                  const n = [...x];
                  [n[i], n[i + d]] = [n[i + d]!, n[i]!];
                  return n;
                })
              }
              onRemove={() => setRows((x) => x.filter((_, j) => j !== i))}
            />
          ))}
        </ol>
        <button type="button" className="btn-secondary mt-2 text-sm" disabled={rows.length >= 10} onClick={() => setRows((x) => [...x, { ...blank("text_customer"), unit: "days" } as Row])}>
          + Add step
        </button>
        <p className="mt-2 text-xs text-gray-600">
          Wording can use {TEMPLATE_FIELDS.map((f) => `{${f}}`).join(", ")}. Texts go out 9 am to 8 pm, Monday to Saturday, and end with &ldquo;Reply STOP to opt out&rdquo; unless
          they mention STOP. Each wait counts from when the card entered the stage, so an email series is e.g. 0, 3 and 7 days; a step still waiting is skipped once the card leaves the stage.
        </p>
      </fieldset>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="active" defaultChecked={a?.active ?? true} /> On
      </label>
    </div>
  );
}

const RUN_TONE: Record<string, string> = { done: "text-emerald-700", skipped: "text-gray-600", failed: "text-red-700", pending: "text-amber-700", running: "text-amber-700" };

/** "+ New automation" anywhere (Sales page): starts on the given pipeline's first stage. */
export function NewAutomationButton({ companyId, ctx, pipelineId = null, button = "+ New automation", className = "btn-primary" }: { companyId: string; ctx: Ctx; pipelineId?: string | null; button?: string; className?: string }) {
  return (
    <FormDialog button={button} className={className} title="New automation" wide action={saveAutomationAction.bind(null, companyId, null)}>
      <Fields ctx={ctx} start={{ pipelineId }} />
    </FormDialog>
  );
}

export function AutomationSettings({ companyId, name, automations, ...ctx }: { companyId: string; name: string; automations: AutomationView[] } & Ctx) {
  return (
    <section aria-label={`${name} automations`} className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{name} automations</h2>
          <p className="text-sm text-gray-600">When a card enters a stage, text or email the customer, make a task, move or tag the card, or alert the team.</p>
        </div>
        <FormDialog button="+ New automation" className="btn-primary" title="New automation" wide action={saveAutomationAction.bind(null, companyId, null)}>
          <Fields ctx={ctx} />
        </FormDialog>
      </div>
      {automations.length === 0 ? (
        <p className="text-sm text-gray-500">No automations yet.</p>
      ) : (
        <ul className="divide-y">
          {automations.map((a) => (
            <li key={a.id} className="space-y-1 py-3 text-sm">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="font-medium">
                    {a.name} <span className={a.active ? "text-emerald-700" : "text-gray-500"}>{a.active ? "On" : "Off"}</span>
                    {a.createdVia === "mcp" && <span className="ml-2 text-xs text-gray-500">made with Claude</span>}
                  </p>
                  <p className="text-gray-700">{a.trigger}:</p>
                  <ol className="ml-5 list-decimal text-gray-700">
                    {a.steps.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ol>
                  {a.warnings.map((w) => (
                    <p key={w} className="text-amber-800">
                      {w}
                    </p>
                  ))}
                </div>
                <span className="flex flex-wrap gap-2">
                  <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title={`Edit ${a.name}`} wide action={saveAutomationAction.bind(null, companyId, a.id)}>
                    <Fields a={a} ctx={ctx} />
                  </FormDialog>
                  <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Turn ${a.active ? "off" : "on"} ${a.name}`} action={setAutomationActiveAction.bind(null, companyId, a.id, !a.active)}>
                    {a.active ? "Turn off" : "Turn on"}
                  </ActionButton>
                  <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Delete ${a.name}`} ask={`Delete "${a.name}"? Steps still waiting won't happen.`} action={deleteAutomationAction.bind(null, companyId, a.id)}>
                    Delete
                  </ActionButton>
                </span>
              </div>
              {a.runs.length > 0 && (
                <details className="text-xs text-gray-600">
                  <summary className="cursor-pointer">Recent activity ({a.runs.length})</summary>
                  <ul className="mt-1 space-y-0.5">
                    {a.runs.map((r, i) => (
                      <li key={i}>
                        {formatDateTime(r.at)} · step {r.action + 1} · <span className={RUN_TONE[r.status]}>{r.status === "pending" ? "waiting" : r.status}</span>
                        {r.note ? ` · ${r.note}` : ""} ·{" "}
                        <a className="underline" href={r.leadId ? `/leads/${r.leadId}` : `/sales/${r.dealId}`}>
                          card
                        </a>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
