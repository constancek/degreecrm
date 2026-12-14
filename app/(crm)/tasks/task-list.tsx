import Link from "next/link";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { formatYmd } from "@/lib/format";
import type { TaskRow } from "@/lib/services/tasks";
import { deleteTaskAction, saveTaskAction, taskDoneAction } from "../task-actions";

type Option = { id: string; name: string };

export function TaskFields({ v, users, records }: { v?: { title: string; notes: string; dueOn: string | null; assignedToId: string | null }; users: Option[]; records?: { value: string; label: string }[] }) {
  return (
    <div className="space-y-3">
      <label className="block">
        <span className="label">Task</span>
        <input name="title" className="input" required maxLength={200} defaultValue={v?.title} placeholder="e.g. Call about tile choice" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="label">Due</span>
          <input name="dueOn" type="date" className="input" defaultValue={v?.dueOn ?? ""} />
        </label>
        <label>
          <span className="label">For</span>
          <select name="assignedToId" className="input" defaultValue={v?.assignedToId ?? ""}>
            <option value="">Anyone in the office</option>
            {users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {records && (
        <label className="block">
          <span className="label">About (optional)</span>
          <select name="record" className="input" defaultValue="">
            <option value="">Nothing in particular</option>
            {records.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        <span className="label">Notes</span>
        <textarea name="notes" className="input" rows={3} maxLength={5000} defaultValue={v?.notes} />
      </label>
      <p className="text-xs text-gray-500">A reminder for the office. Nothing is texted or emailed.</p>
    </div>
  );
}

/** A list of tasks with Done / Edit / Delete. `about` shows what each task is about (off on a deal's or job's own page). */
export function TaskList({ tasks, users, today, about = true, empty = "No tasks." }: { tasks: TaskRow[]; users: Option[]; today: string; about?: boolean; empty?: string }) {
  if (tasks.length === 0) return <p className="text-sm text-gray-500">{empty}</p>;
  return (
    <ul className="divide-y divide-gray-100">
      {tasks.map((t) => {
        const late = !t.doneAt && t.dueOn && t.dueOn < today;
        return (
          <li key={t.id} className="flex flex-wrap items-start gap-3 py-2.5">
            <ActionButton
              className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded border text-xs ${t.doneAt ? "border-emerald-600 bg-emerald-600 text-white" : "border-gray-400 bg-white hover:border-gray-700"}`}
              label={t.doneAt ? `Mark not done: ${t.title}` : `Mark done: ${t.title}`}
              action={taskDoneAction.bind(null, t.id, !t.doneAt)}
            >
              {t.doneAt ? "✓" : ""}
            </ActionButton>
            <div className="min-w-0 flex-1 text-sm">
              <p className={`font-medium ${t.doneAt ? "text-gray-500 line-through" : "text-gray-900"}`}>{t.title}</p>
              <p className="text-xs text-gray-500">
                {t.dueOn && <span className={late ? "font-semibold text-red-700" : ""}>{late ? "Overdue · " : "Due "}{formatYmd(t.dueOn)}</span>}
                {t.dueOn && " · "}
                {t.assignedTo?.name ?? "Anyone"}
                {t.doneAt && ` · done by ${t.doneByName || "someone"}`}
              </p>
              {about && (t.deal || t.job) && (
                <p className="text-xs">
                  {t.deal && (
                    <Link href={`/sales/${t.deal.id}`} className="text-brand hover:underline">
                      Deal: {t.deal.title}
                    </Link>
                  )}
                  {t.job && (
                    <Link href={`/jobs/${t.job.id}`} className="text-brand hover:underline">
                      Job {t.job.number}: {t.job.title}
                    </Link>
                  )}
                </p>
              )}
              {t.notes && <p className="mt-1 whitespace-pre-line text-gray-600">{t.notes}</p>}
            </div>
            <div className="flex gap-1.5">
              <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title="Edit task" action={saveTaskAction.bind(null, t.companyId, t.id, null)}>
                <TaskFields v={t} users={users} />
              </FormDialog>
              <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" label={`Delete task ${t.title}`} ask={`Delete "${t.title}"?`} action={deleteTaskAction.bind(null, t.id)}>
                Delete
              </ActionButton>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
