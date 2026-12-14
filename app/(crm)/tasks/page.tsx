import type { Metadata } from "next";
import Link from "next/link";
import { FormDialog } from "@/components/ui/form-dialog";
import { companyScope } from "@/lib/company-scope";
import { easternYmd } from "@/lib/services/dispatch";
import { scheduleUsers } from "@/lib/services/job-schedule";
import { taskList, taskRecords } from "@/lib/services/tasks";
import { saveTaskAction } from "../task-actions";
import { TaskFields, TaskList } from "./task-list";

export const metadata: Metadata = { title: "Tasks" };

export default async function TasksPage({ searchParams }: PageProps<"/tasks">) {
  const { user, current } = await companyScope();
  const sp = await searchParams;
  const who = sp.who === "all" ? "all" : "mine";
  const status = sp.status === "done" ? "done" : "open";
  const today = easternYmd(new Date());
  const [tasks, users, records] = await Promise.all([taskList(user, current.id, { who, status }), scheduleUsers(user, current.id), taskRecords(user, current.id)]);
  const href = (p: { who?: string; status?: string }) => {
    const q = new URLSearchParams({ ...(who === "all" ? { who } : {}), ...(status === "done" ? { status } : {}) });
    for (const [k, v] of Object.entries(p)) if (v) q.set(k, v); else q.delete(k);
    return `/tasks${q.size ? `?${q}` : ""}`;
  };
  const groups =
    status === "done"
      ? [["Done", tasks]] as const
      : ([
          ["Overdue", tasks.filter((t) => t.dueOn && t.dueOn < today)],
          ["Today", tasks.filter((t) => t.dueOn === today)],
          ["Coming up", tasks.filter((t) => t.dueOn && t.dueOn > today)],
          ["No due date", tasks.filter((t) => !t.dueOn)],
        ] as const);
  const pill = (on: boolean) => `px-4 py-2 ${on ? "bg-gray-100 font-semibold" : "hover:bg-gray-50"}`;

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-3xl font-semibold tracking-tight">Tasks</h1>
        <FormDialog button="+ New task" className="btn-primary" title="New task" action={saveTaskAction.bind(null, current.id, null, null)}>
          <TaskFields users={users} records={records} />
        </FormDialog>
      </div>
      <div className="flex flex-wrap gap-3">
        <nav aria-label="Whose tasks" className="inline-flex overflow-hidden rounded-lg border border-gray-200 bg-white text-sm">
          <Link href={href({ who: "" })} aria-current={who === "mine" ? "page" : undefined} className={pill(who === "mine")}>
            My tasks
          </Link>
          <Link href={href({ who: "all" })} aria-current={who === "all" ? "page" : undefined} className={`border-l border-gray-200 ${pill(who === "all")}`}>
            Everyone&apos;s
          </Link>
        </nav>
        <nav aria-label="Task status" className="inline-flex overflow-hidden rounded-lg border border-gray-200 bg-white text-sm">
          <Link href={href({ status: "" })} aria-current={status === "open" ? "page" : undefined} className={pill(status === "open")}>
            To do
          </Link>
          <Link href={href({ status: "done" })} aria-current={status === "done" ? "page" : undefined} className={`border-l border-gray-200 ${pill(status === "done")}`}>
            Done
          </Link>
        </nav>
      </div>
      {who === "mine" && <p className="text-sm text-gray-500">Yours, plus tasks for anyone in the office.</p>}
      {tasks.length === 0 ? (
        <p className="card p-6 text-center text-gray-500">{status === "open" ? "Nothing to do. Nice." : "Nothing done yet."}</p>
      ) : (
        groups
          .filter(([, list]) => list.length > 0)
          .map(([title, list]) => (
            <section key={title} aria-label={title} className="card p-4">
              <h2 className={`font-semibold ${title === "Overdue" ? "text-red-700" : ""}`}>
                {title} <span className="text-sm font-normal text-gray-500">({list.length})</span>
              </h2>
              <TaskList tasks={[...list]} users={users} today={today} />
            </section>
          ))
      )}
    </div>
  );
}
