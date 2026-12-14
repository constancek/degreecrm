import { FormDialog } from "@/components/ui/form-dialog";
import { STAGES } from "@/lib/stages";
import { ALWAYS_SHOWN } from "@/lib/services/pipeline-columns";
import type { LeadStage } from "@/generated/prisma/enums";
import { savePipelineColumnsAction } from "./pipeline-column-actions";

export function PipelineColumnSettings({ hidden }: { hidden: LeadStage[] }) {
  const choices = STAGES.filter((s) => s.id !== "lost");
  return (
    <section aria-label="Pipeline columns" className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold">Degree of Comfort pipeline columns</h2>
          <p className="text-sm text-gray-600">Hide columns the team doesn&apos;t use. Hiding never moves a lead or changes what a stage does; the board offers &ldquo;Show hidden columns&rdquo; when a lead sits in one.</p>
        </div>
        <FormDialog button="Choose columns" title="Pipeline columns" className="btn-primary" action={savePipelineColumnsAction}>
          <fieldset>
            <legend className="label">Show these columns</legend>
            <div className="grid gap-1 sm:grid-cols-2">
              {choices.map((s) => (
                <label key={s.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="shown" value={s.id} defaultChecked={!hidden.includes(s.id)} disabled={ALWAYS_SHOWN.includes(s.id)} /> {s.label}
                  {ALWAYS_SHOWN.includes(s.id) && <span className="text-xs text-gray-500">(always)</span>}
                </label>
              ))}
            </div>
          </fieldset>
        </FormDialog>
      </div>
      <p className="text-sm">{hidden.length === 0 ? "Every column shows." : `Hidden: ${hidden.map((h) => STAGES.find((s) => s.id === h)?.label ?? h).join(", ")}.`}</p>
    </section>
  );
}
