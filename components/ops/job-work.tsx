"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import { addExpenseAction, addTaskAction, applyChecklistAction, deleteExpenseAction, deleteTaskAction, deleteWorkAction, logWorkAction, setTaskDoneAction } from "@/app/(crm)/work-actions";
import { Modal } from "@/lib/client/modal";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import type { CrewOption, JobCosts } from "@/lib/services/work";
import { EXPENSE_CATEGORIES, EXPENSE_LABEL } from "@/lib/work-labels";
import type { PayType } from "@/generated/prisma/enums";

const money = (c: number) => formatCents(c, { cents: true });

/** A "Delete" link that asks first and shows the server's reason if it can't. */
function DeleteLink({ ask, label, action }: { ask: string; label: string; action: () => Promise<{ error?: string }> }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <>
      <button type="button" className="text-xs text-gray-500 underline hover:text-red-700 pointer-coarse:py-3" aria-label={label} disabled={pending} onClick={() => confirm(ask) && start(async () => setError((await action()).error ?? ""))}>
        Delete
      </button>
      <ErrorText text={error} />
    </>
  );
}

function FormButtons({ pending, onClose, submit }: { pending: boolean; onClose: () => void; submit: string }) {
  return (
    <div className="flex justify-end gap-2">
      <button type="button" className="btn-secondary" onClick={onClose}>
        Cancel
      </button>
      <button className="btn-primary" disabled={pending}>
        {pending ? "Saving…" : submit}
      </button>
    </div>
  );
}

// ---- Work ---------------------------------------------------------------------------------

export function WorkCard({ jobId, work, crew, today, fromBooks }: { jobId: string; work: JobCosts["work"]; crew: CrewOption[]; today: string; fromBooks?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card p-4">
      {fromBooks && <p className="mb-2 text-sm text-gray-600">Crew work here is for the Pay page and 1099s. It isn&apos;t counted in the job&apos;s costs: those come from Admin Kathy (payroll hours, bills).</p>}
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Crew work</h2>
        {crew.length > 0 && (
          <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
            Log work
          </button>
        )}
      </div>
      {work.length === 0 ? (
        <p className="mt-2 text-sm text-gray-600">
          {crew.length ? "Nothing logged yet. Log days, hours or a job price and it shows up on the Pay page." : "Add people under Crew first, then log their work here."}
        </p>
      ) : (
        <ul className="mt-2 divide-y text-sm">
          {work.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="w-16 text-gray-600">{formatYmd(w.date)}</span>
              <span className="min-w-0">
                <Link href={`/crew/${w.workerId}`} className="font-medium text-brand hover:underline">
                  {w.who}
                </Link>
                <span className="block text-xs text-gray-500">{[w.line, w.note].filter(Boolean).join(", ")}</span>
              </span>
              <span className="ml-auto tabular-nums">{money(w.amountCents)}</span>
              <span className="w-14 text-right">{w.paid ? <span className="text-green-800">Paid</span> : <DeleteLink ask="Delete this entry?" label={`Delete work by ${w.who}`} action={() => deleteWorkAction(jobId, w.id)} />}</span>
            </li>
          ))}
        </ul>
      )}
      {open && <LogWorkDialog jobId={jobId} crew={crew} today={today} onClose={() => setOpen(false)} />}
    </section>
  );
}

function LogWorkDialog({ jobId, crew, today, onClose }: { jobId: string; crew: CrewOption[]; today: string; onClose: () => void }) {
  const { state, pending, onSubmit } = useKeepForm(logWorkAction.bind(null, jobId), onClose);
  const [who, setWho] = useState<CrewOption | null>(null);
  const [payType, setPayType] = useState<PayType>("day");
  const [qty, setQty] = useState("1");
  const [rate, setRate] = useState("");
  const pick = (id: string) => {
    const w = crew.find((c) => c.id === id) ?? null;
    setWho(w);
    if (!w) return;
    setPayType(w.payType);
    setRate(w.rateCents ? (w.rateCents / 100).toFixed(2) : "");
    setQty(w.payType === "hourly" ? "8" : "1");
  };
  const total = (payType === "job" ? 1 : Number(qty)) * Number(rate.replace(/[$,]/g, ""));
  return (
    <Modal title="Log work" onClose={onClose}>
      <form onSubmit={onSubmit} className="mt-3 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label>
            <span className="label">Who</span>
            <select name="workerId" className="input" value={who?.id ?? ""} onChange={(e) => pick(e.target.value)}>
              <option value="">Pick someone</option>
              {crew.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Date</span>
            <input name="date" type="date" className="input" defaultValue={today} />
          </label>
          <label>
            <span className="label">Paid by</span>
            <select name="payType" className="input" value={payType} onChange={(e) => setPayType(e.target.value as PayType)}>
              <option value="day">Day</option>
              <option value="hourly">Hour</option>
              <option value="job">Job price</option>
            </select>
          </label>
          {payType !== "job" && (
            <label>
              <span className="label">{payType === "day" ? "Days" : "Hours"}</span>
              <input name="qty" inputMode="decimal" className="input" value={qty} onChange={(e) => setQty(e.target.value)} />
            </label>
          )}
          <label>
            <span className="label">{payType === "job" ? "Price ($)" : "Rate ($)"}</span>
            <input name="rate" inputMode="decimal" className="input" value={rate} onChange={(e) => setRate(e.target.value)} />
          </label>
        </div>
        <label className="block">
          <span className="label">What they did (optional)</span>
          <input name="note" className="input" />
        </label>
        {total > 0 && <p className="text-sm">Total {money(Math.round(total * 100))}</p>}
        <ErrorText text={state?.error} />
        <FormButtons pending={pending} onClose={onClose} submit="Save work" />
      </form>
    </Modal>
  );
}

// ---- Other costs ------------------------------------------------------------------------------

/** `locked`: the company's costs come from Admin Kathy, so older ones entered here are only listed (not counted, not added to). */
export function ExpenseCard({ jobId, expenses, today, locked }: { jobId: string; expenses: JobCosts["expenses"]; today: string; locked?: boolean }) {
  const [open, setOpen] = useState(false);
  if (locked && expenses.length === 0) return null;
  return (
    <section className="card p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">{locked ? "Costs entered here before Kathy" : "Other costs"}</h2>
        {!locked && (
          <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
            Add cost
          </button>
        )}
      </div>
      {locked && <p className="mt-1 text-sm text-gray-600">Not counted: this company&apos;s job costs come from Admin Kathy.</p>}
      {expenses.length === 0 ? (
        <p className="mt-2 text-sm text-gray-600">None yet. Permits, dumpsters, rentals and receipts that aren&apos;t on a purchase order go here.</p>
      ) : (
        <ul className="mt-2 divide-y text-sm">
          {expenses.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <span className="w-16 text-gray-600">{formatYmd(e.date)}</span>
              <span>
                {e.label}
                {(e.vendor || e.note) && <span className="block text-xs text-gray-500">{[e.vendor, e.note].filter(Boolean).join(", ")}</span>}
              </span>
              <span className="ml-auto tabular-nums">{money(e.amountCents)}</span>
              {!locked && (
                <span className="w-14 text-right">
                  <DeleteLink ask="Delete this cost?" label={`Delete ${e.label}`} action={() => deleteExpenseAction(jobId, e.id)} />
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {open && <ExpenseDialog jobId={jobId} today={today} onClose={() => setOpen(false)} />}
    </section>
  );
}

function ExpenseDialog({ jobId, today, onClose }: { jobId: string; today: string; onClose: () => void }) {
  const { state, pending, onSubmit } = useKeepForm(addExpenseAction.bind(null, jobId), onClose);
  return (
    <Modal title="Add cost" onClose={onClose}>
      <form onSubmit={onSubmit} className="mt-3 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <label>
            <span className="label">What for</span>
            <select name="category" className="input">
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {EXPENSE_LABEL[c]}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Amount ($)</span>
            <input name="amount" inputMode="decimal" className="input" />
          </label>
          <label>
            <span className="label">Date</span>
            <input name="date" type="date" className="input" defaultValue={today} />
          </label>
          <label>
            <span className="label">Paid to (optional)</span>
            <input name="vendor" className="input" />
          </label>
        </div>
        <label className="block">
          <span className="label">Note (optional)</span>
          <input name="note" className="input" />
        </label>
        <ErrorText text={state?.error} />
        <FormButtons pending={pending} onClose={onClose} submit="Save cost" />
      </form>
    </Modal>
  );
}

// ---- Checklist --------------------------------------------------------------------------------------

type Task = { id: string; title: string; dueOn: string | null; done: boolean; doneByName: string };

export function ChecklistCard({ jobId, tasks: saved, templates, today }: { jobId: string; tasks: Task[]; templates: { id: string; name: string }[]; today: string }) {
  // Ticks show right away and go back if the save fails.
  const [tasks, tick] = useOptimistic(saved, (list, t: { id: string; done: boolean }) => list.map((x) => (x.id === t.id ? { ...x, done: t.done } : x)));
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [title, setTitle] = useState("");
  const [dueOn, setDueOn] = useState("");
  const run = (fn: () => Promise<{ error?: string }>, ok?: () => void) =>
    start(async () => {
      const r = await fn();
      setError(r.error ?? "");
      if (!r.error) ok?.();
    });
  const done = tasks.filter((t) => t.done).length;
  return (
    <section className="card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">
          Checklist{" "}
          {tasks.length > 0 && (
            <span className="text-sm font-normal text-gray-600">
              {done} of {tasks.length} done
            </span>
          )}
        </h2>
        {templates.length > 0 ? (
          <select className="input w-auto py-1.5" aria-label="Add a saved checklist" value="" disabled={pending} onChange={(e) => e.target.value && run(() => applyChecklistAction(jobId, e.target.value))}>
            <option value="">Add saved checklist</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        ) : (
          <Link href="/jobs/checklists" className="text-sm text-brand underline">
            Saved checklists
          </Link>
        )}
      </div>
      {tasks.length > 0 && (
        <ul className="mt-2 divide-y text-sm">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-3 py-2">
              <label className="flex min-w-0 flex-1 items-start gap-3">
                <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={t.done} onChange={(e) => {
                  const done = e.target.checked;
                  run(() => {
                    tick({ id: t.id, done });
                    return setTaskDoneAction(jobId, t.id, done);
                  });
                }} />
                <span className={t.done ? "text-gray-500 line-through" : ""}>{t.title}</span>
              </label>
              {t.done ? <span className="text-xs text-gray-500">{t.doneByName}</span> : t.dueOn && <span className={`text-xs whitespace-nowrap ${t.dueOn < today ? "font-medium text-red-700" : "text-gray-600"}`}>{t.dueOn < today ? "Late, due" : "Due"} {formatYmd(t.dueOn)}</span>}
              <button type="button" className="icon-btn" aria-label={`Remove ${t.title}`} disabled={pending} onClick={() => run(() => deleteTaskAction(jobId, t.id))}>
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-3 flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          run(
            () => addTaskAction(jobId, title, dueOn),
            () => {
              setTitle("");
              setDueOn("");
            },
          );
        }}
      >
        <input className="input min-w-40 flex-1" placeholder="Add an item" aria-label="New checklist item" value={title} onChange={(e) => setTitle(e.target.value)} />
        <input type="date" className="input w-auto" aria-label="Due date (optional)" value={dueOn} onChange={(e) => setDueOn(e.target.value)} />
        <button className="btn-secondary" disabled={pending || !title.trim()}>
          Add
        </button>
      </form>
      <ErrorText text={error} />
    </section>
  );
}
