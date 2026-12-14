import { FormDialog } from "@/components/ui/form-dialog";
import { formatCents } from "@/lib/money";
import type { goalProgress } from "@/lib/services/goals";
import { saveGoalsAction } from "./goal-actions";

type Progress = Awaited<ReturnType<typeof goalProgress>>;
const monthName = (month: string) => new Intl.DateTimeFormat("en-US", { month: "long", timeZone: "UTC" }).format(new Date(`${month}-01T12:00:00Z`));
const money = (c: number | null) => (c ? (c / 100).toFixed(2) : "");

/** Owner's monthly goals on Home: collected and sold so far, against the goal and an even pace. */
export function GoalsSection({ companyId, progress, soldHelp }: { companyId: string; progress: Progress; soldHelp: string }) {
  const { collected, sold } = progress;
  return (
    <section aria-label="Monthly goals" className="card mt-4 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-semibold">{monthName(progress.month)} so far</h2>
        <span className="text-sm text-gray-600">
          {progress.daysLeft} day{progress.daysLeft === 1 ? "" : "s"} left
        </span>
        <FormDialog button={collected.goalCents || sold.goalCents ? "Change goals" : "Set goals"} title="Monthly goals" className="btn-secondary ml-auto" action={saveGoalsAction.bind(null, companyId)}>
          <p className="text-sm text-gray-600">The same goal every month. Leave a box empty for no goal.</p>
          <label className="block">
            <span className="label">Collected each month ($)</span>
            <input name="collected" className="input" inputMode="decimal" defaultValue={money(collected.goalCents)} />
          </label>
          <label className="block">
            <span className="label">Sold each month ($)</span>
            <input name="sold" className="input" inputMode="decimal" defaultValue={money(sold.goalCents)} />
          </label>
          <p className="text-xs text-gray-500">{soldHelp}</p>
        </FormDialog>
      </div>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <GoalBar label="Collected" line={collected} />
        <GoalBar label="Sold" line={sold} />
      </div>
    </section>
  );
}

function GoalBar({ label, line }: { label: string; line: Progress["collected"] }) {
  const pct = line.percent ?? 0;
  const behind = line.paceCents != null && line.doneCents < line.paceCents;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm text-gray-600">{label}</span>
        <span className="code text-lg font-semibold">{formatCents(line.doneCents)}</span>
      </div>
      {line.goalCents ? (
        <>
          <div
            className="relative mt-2 h-2 bg-gray-200"
            role="meter"
            aria-label={`${label} toward the goal`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(pct, 100)}
            aria-valuetext={`${pct}% of ${formatCents(line.goalCents)}`}
          >
            <div className={`h-full ${pct >= 100 ? "bg-emerald-600" : "bg-brand"}`} style={{ width: `${Math.min(pct, 100)}%` }} />
            {line.paceCents != null && line.paceCents < line.goalCents && (
              <div className="absolute -top-1 h-4 w-px bg-gray-700" style={{ left: `${Math.round((line.paceCents / line.goalCents) * 100)}%` }} title="Even pace for today" />
            )}
          </div>
          <p className="mt-1 text-sm text-gray-600">
            {pct}% of {formatCents(line.goalCents)}
            {pct < 100 && line.paceCents != null && (behind ? `, ${formatCents(line.paceCents - line.doneCents)} behind an even pace` : ", on pace")}
          </p>
        </>
      ) : (
        <p className="mt-1 text-sm text-gray-500">No goal set</p>
      )}
    </div>
  );
}
