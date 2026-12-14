"use client";

import { useState } from "react";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { savePipelineAction, setPipelineArchivedAction } from "./workflow-actions";

type Stage = { id?: string; countsAs: string };
type Pipeline = { id: string; name: string; archived: boolean; stages: { id: string; name: string; after: string }[] };
type Choice = { id: string; label: string };

/** The stage list of a pipeline: which built-in stages it uses, in order. Sent as JSON in "stages". */
function StageRows({ initial, countsAs }: { initial: Stage[]; countsAs: Choice[] }) {
  const [rows, setRows] = useState<Stage[]>(initial.length ? initial : [{ countsAs: countsAs[0]!.id }]);
  const set = (i: number, patch: Partial<Stage>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const move = (i: number, d: -1 | 1) =>
    setRows((r) => {
      const n = [...r];
      [n[i], n[i + d]] = [n[i + d]!, n[i]!];
      return n;
    });
  const unused = countsAs.filter((c) => !rows.some((r) => r.countsAs === c.id));
  return (
    <fieldset className="space-y-2">
      <legend className="label">Stages, in order</legend>
      <input type="hidden" name="stages" value={JSON.stringify(rows)} />
      {rows.map((r, i) => (
        <div key={r.id ?? `new-${i}`} className="flex flex-wrap items-center gap-2">
          <select className="input min-w-48 flex-1" value={r.countsAs} aria-label={`Stage ${i + 1}`} onChange={(e) => set(i, { countsAs: e.target.value })}>
            {countsAs.map((c) => (
              <option key={c.id} value={c.id} disabled={c.id !== r.countsAs && rows.some((x) => x.countsAs === c.id)}>
                {c.label}
              </option>
            ))}
          </select>
          <span className="flex gap-1">
            <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={i === 0} aria-label={`Move stage ${i + 1} up`} onClick={() => move(i, -1)}>
              ↑
            </button>
            <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={i === rows.length - 1} aria-label={`Move stage ${i + 1} down`} onClick={() => move(i, 1)}>
              ↓
            </button>
            <button type="button" className="btn-secondary px-2 py-1 text-xs" disabled={rows.length === 1} aria-label={`Remove stage ${i + 1}`} onClick={() => setRows((x) => x.filter((_, j) => j !== i))}>
              Remove
            </button>
          </span>
        </div>
      ))}
      <button type="button" className="btn-secondary text-sm" disabled={!unused.length} onClick={() => setRows((r) => [...r, { countsAs: unused[0]!.id }])}>
        + Add stage
      </button>
      <p className="text-xs text-gray-600">
        Pick the stages this pipeline uses and put them in order. Each one works like the same stage on the main sales board (sending a proposal moves a
        deal to Proposal Sent). Removing a stage moves its deals to the first stage and switches off automations on it.
      </p>
    </fieldset>
  );
}

function Fields({ p, countsAs }: { p?: Pipeline; countsAs: Choice[] }) {
  return (
    <div className="space-y-4">
      <label className="block">
        <span className="label">Pipeline name</span>
        <input name="name" className="input" required maxLength={60} defaultValue={p?.name} placeholder="e.g. Roofing" />
      </label>
      <StageRows initial={p?.stages.map((s) => ({ id: s.id, countsAs: s.after })) ?? []} countsAs={countsAs} />
    </div>
  );
}

/** New or edit pipeline, as a button + dialog (Settings and the Sales page). */
export function PipelineDialog({ companyId, countsAs, pipeline, button, className = "btn-secondary", openAfter }: { companyId: string; countsAs: Choice[]; pipeline?: Pipeline; button: string; className?: string; openAfter?: boolean }) {
  return (
    <FormDialog button={button} className={className} title={pipeline ? `Edit ${pipeline.name}` : "New pipeline"} wide action={savePipelineAction.bind(null, companyId, pipeline?.id ?? null)}>
      {openAfter && <input type="hidden" name="openAfter" value="1" />}
      <Fields p={pipeline} countsAs={countsAs} />
    </FormDialog>
  );
}

export function PipelineSettings({ companyId, name, pipelines, countsAs }: { companyId: string; name: string; pipelines: Pipeline[]; countsAs: Choice[] }) {
  return (
    <section aria-label={`${name} pipelines`} className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">{name} pipelines</h2>
          <p className="text-sm text-gray-600">Extra sales boards with their own stages, next to the built-in Sales pipeline. Each shows as a tab on the Sales page.</p>
        </div>
        <FormDialog button="+ New pipeline" className="btn-primary" title="New pipeline" wide action={savePipelineAction.bind(null, companyId, null)}>
          <Fields countsAs={countsAs} />
        </FormDialog>
      </div>
      {pipelines.length === 0 ? (
        <p className="text-sm text-gray-500">No pipelines of your own yet.</p>
      ) : (
        <ul className="divide-y">
          {pipelines.map((p) => (
            <li key={p.id} className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm">
              <div>
                <p className={p.archived ? "text-gray-500 line-through" : "font-medium"}>
                  {p.name} {p.archived && <span className="no-underline">(archived)</span>}
                </p>
                <p className="text-gray-600">{p.stages.map((s) => s.name).join(" → ")}</p>
              </div>
              <span className="flex gap-2">
                {!p.archived && (
                  <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title={`Edit ${p.name}`} wide action={savePipelineAction.bind(null, companyId, p.id)}>
                    <Fields p={p} countsAs={countsAs} />
                  </FormDialog>
                )}
                <ActionButton
                  className="btn-secondary px-2 py-1 text-xs"
                  label={`${p.archived ? "Restore" : "Archive"} ${p.name}`}
                  ask={p.archived ? undefined : `Archive ${p.name}? Its automations are switched off.`}
                  action={setPipelineArchivedAction.bind(null, companyId, p.id, !p.archived)}
                >
                  {p.archived ? "Restore" : "Archive"}
                </ActionButton>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
