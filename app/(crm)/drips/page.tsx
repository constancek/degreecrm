import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { waitText } from "@/lib/auto-messages";
import { dripOverview, sampleValues, type DripBoard } from "@/lib/services/drips";
import { ActionButton } from "@/components/ui/action-button";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import { SwitchButton } from "@/components/ui/switch-button";
import * as A from "../drip-actions";
import { StepFields } from "./step-fields";

export const metadata: Metadata = { title: "Drips" };

const METHOD_TEXT: Record<string, string> = { email: "Send email", sms: "Send text", both: "Send email and text" };

/** Bulldog drips (DripJobs "Drips"): pick a pipeline and a stage; its sequences and their drips. Owner only. */
export default async function DripsPage({ searchParams }: PageProps<"/drips">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/automations");
  if (user.role !== "owner") redirect("/sales");
  const sp = await searchParams;
  const one = (k: string) => (typeof sp[k] === "string" ? (sp[k] as string) : "");
  const board = (["deal", "pipeline", "job"].includes(one("board")) ? one("board") : "deal") as DripBoard;
  const data = await dripOverview(user, current.id, board, board === "pipeline" ? one("pipeline") || null : null);
  const stage = data.stages.find((s) => s.key === one("stage")) ?? data.stages[0]!;
  const sample = sampleValues(current, user);
  const tabHref = (b: { board: string; pipelineId: string | null }) => `/drips?board=${b.board}${b.pipelineId ? `&pipeline=${b.pipelineId}` : ""}`;
  const here = tabHref(data.board);
  const trigger = data.board.board === "job" ? `Job set to ${stage.label}` : stage.key === "cold" ? "New Lead Created" : `Deal enters ${stage.label}`;
  const companyId = current.id;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Drips</h1>
          <p className="mt-0.5 max-w-2xl text-sm text-gray-600">
            Emails and texts that go out by themselves after a deal enters a stage, or a job reaches a status. A card leaving the stage stops its drip. Contacts who opted out are skipped.
          </p>
        </div>
        <SwitchButton on={data.on} label="Drips on" action={A.dripsOnAction.bind(null, companyId)} />
      </div>
      {data.sendMode === "test" && (
        <p className="border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          {current.shortName} is in test mode: drips only reach the test addresses and numbers in{" "}
          <Link href="/settings?section=email" className="underline">
            Settings
          </Link>
          .
        </p>
      )}

      <nav aria-label="Pipelines" className="flex flex-wrap gap-1 border-b border-gray-200">
        {data.boards.map((b) => {
          const on = b.board === data.board.board && b.pipelineId === data.board.pipelineId;
          return (
            <Link key={tabHref(b)} href={tabHref(b)} aria-current={on ? "page" : undefined} className={`-mb-px border-b-2 px-3 py-2 text-sm ${on ? "border-brand font-semibold text-gray-900" : "border-transparent text-gray-600 hover:text-gray-900"}`}>
              {b.board === "job" ? "Jobs Pipeline" : b.board === "deal" ? "Sales Pipeline" : b.name}
            </Link>
          );
        })}
      </nav>

      <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
        <nav aria-label="Pipeline Stages" className="card p-2">
          <p className="px-2 py-1 text-xs font-semibold text-gray-600">Pipeline Stages</p>
          <ul>
            {data.stages.map((s) => (
              <li key={s.key}>
                <Link href={`${here}&stage=${encodeURIComponent(s.key)}`} aria-current={s.key === stage.key ? "page" : undefined} className={`block px-2 py-1.5 ${s.key === stage.key ? "bg-gray-100" : "hover:bg-gray-50"}`}>
                  <span className="block text-sm font-medium text-gray-900">{s.label}</span>
                  <span className="block text-xs text-gray-600">
                    {s.sequences.length} sequence{s.sequences.length === 1 ? "" : "s"} · {s.dripCount} drip{s.dripCount === 1 ? "" : "s"}
                  </span>
                </Link>
                {s.key === stage.key && s.sequences.length > 0 && (
                  <ul className="mb-1 ml-2 border-l border-gray-200 pl-2">
                    {s.sequences.map((q) => (
                      <li key={q.id} className="flex items-center justify-between gap-2 py-0.5 text-xs text-gray-700">
                        <span className={q.active ? "" : "line-through"}>{q.name}</span>
                        {q.isDefault && <Badge label="Default" tone="bg-gray-800 text-white" />}
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            ))}
          </ul>
          {data.board.board !== "job" && (
            <Link href="/automations" className="mt-2 block px-2 text-xs text-gray-600 underline">
              + Add Custom Stage
            </Link>
          )}
        </nav>

        <section aria-label={`${stage.label} drips`} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-gray-900">{stage.label}</h2>
            <FormDialog button="+ Add Sequence" title="Add Sequence" className="btn-primary" action={A.addSequenceAction.bind(null, companyId, data.board.board, data.board.pipelineId, stage.key)}>
              <label className="block">
                <span className="label">Sequence name</span>
                <input name="name" required maxLength={100} className="input mt-1 w-full" />
              </label>
              <p className="text-xs text-gray-600">The first sequence of a stage is its default: cards entering the stage start on it.</p>
            </FormDialog>
          </div>
          {!stage.sequences.length && <p className="text-sm text-gray-600">No sequences for this stage yet.</p>}
          {stage.sequences.map((seq) => (
            <article key={seq.id} aria-label={seq.name} className="card space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="flex items-center gap-2 text-base font-semibold text-gray-900">
                    {seq.name}
                    {seq.isDefault && <Badge label="Default" tone="bg-sky-50 text-sky-800" />}
                  </h3>
                  <p className="text-sm text-gray-600">
                    Trigger: <strong>{trigger}</strong>
                    {seq.running ? ` · ${seq.running} card${seq.running === 1 ? "" : "s"} on it now` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <SwitchButton on={seq.active} label="Active" action={A.sequenceActiveAction.bind(null, companyId, seq.id)} />
                  {!seq.isDefault && (
                    <ActionButton action={A.defaultSequenceAction.bind(null, companyId, seq.id)} label={`Make ${seq.name} the default`}>
                      Make default
                    </ActionButton>
                  )}
                  <FormDialog button="Rename" title="Rename sequence" action={A.renameSequenceAction.bind(null, companyId, seq.id)}>
                    <label className="block">
                      <span className="label">Sequence name</span>
                      <input name="name" required maxLength={100} defaultValue={seq.name} className="input mt-1 w-full" />
                    </label>
                  </FormDialog>
                  <ActionButton action={A.deleteSequenceAction.bind(null, companyId, seq.id)} ask={`Delete the sequence "${seq.name}"? Cards on it stop getting its drips.`} label={`Delete ${seq.name}`}>
                    Delete
                  </ActionButton>
                </div>
              </div>
              <ol className="space-y-2">
                {seq.steps.map((st) => (
                  <li key={st.id} aria-label={st.name} className={`flex flex-wrap items-center justify-between gap-2 border border-gray-200 p-3 ${st.active ? "" : "opacity-60"}`}>
                    <div>
                      <p className="text-sm text-gray-900">
                        {METHOD_TEXT[st.method]} <strong>{waitText(st.waitMinutes)}</strong> after trigger
                      </p>
                      <p className="text-sm font-medium text-gray-700">{st.name}</p>
                      <p className="text-xs text-gray-600">
                        {st.method === "sms" ? "No open tracking. Open tracking isn't available for text messages." : st.sent ? `${Math.round((st.opened / st.sent) * 100)}% opened (${st.opened} of ${st.sent} emails)` : "Not sent yet"}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <SwitchButton on={st.active} label="Active" action={A.stepActiveAction.bind(null, companyId, st.id)} />
                      <FormDialog button="Edit" title="Edit Drip" wide action={A.saveStepAction.bind(null, companyId, seq.id, st.id)}>
                        <StepFields step={st} sample={sample} />
                      </FormDialog>
                      <FormDialog button="Send test" title="Send Test" submit="Send" action={A.testStepAction.bind(null, companyId, st.id)}>
                        <p className="text-sm text-gray-600">Sends this drip now with sample values. Test mode applies.</p>
                        {st.method !== "sms" && (
                          <label className="block">
                            <span className="label">Email to</span>
                            <input name="email" type="email" defaultValue={user.email} className="input mt-1 w-full" />
                          </label>
                        )}
                        {st.method !== "email" && (
                          <label className="block">
                            <span className="label">Text to</span>
                            <input name="phone" type="tel" defaultValue="" className="input mt-1 w-full" />
                          </label>
                        )}
                      </FormDialog>
                      <ActionButton action={A.deleteStepAction.bind(null, companyId, st.id)} ask={`Delete the drip "${st.name}"?`} label={`Delete ${st.name}`}>
                        Delete
                      </ActionButton>
                    </div>
                  </li>
                ))}
              </ol>
              <FormDialog button="+ Add Drip" title="Add Drip" wide action={A.saveStepAction.bind(null, companyId, seq.id, null)}>
                <StepFields sample={sample} />
              </FormDialog>
            </article>
          ))}
        </section>
      </div>
    </div>
  );
}
