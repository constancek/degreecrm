import Link from "next/link";
import type { Actor } from "@/lib/services/actor";
import { cardDrips } from "@/lib/services/drips";
import { ActionButton } from "@/components/ui/action-button";
import { FormDialog } from "@/components/ui/form-dialog";
import { startDripAction, stopDripAction } from "../drip-actions";

const WHEN = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const STATUS: Record<string, string> = { pending: "Due", running: "Sending", sent: "Sent", skipped: "Skipped", failed: "Failed" };

/** A deal's or job's drip: the sequence running, its drips (due / sent / skipped), Stop and Start / Change. */
export async function DripPanel({ user, card }: { user: Actor; card: { dealId?: string; jobId?: string } }) {
  const d = await cardDrips(user, card).catch(() => null);
  if (!d) return null;
  const active = d.enrollments.find((e) => e.status === "active");
  const last = active ?? d.enrollments[0];
  const startable = d.options.filter((o) => o.active);
  return (
    <section aria-label="Drip" className="space-y-2 border-t border-gray-200 pt-4 text-sm">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold text-gray-900">Drip</h2>
        {user.kind === "user" && user.role === "owner" && (
          <Link href="/drips" className="text-xs text-gray-600 underline">
            Edit drips
          </Link>
        )}
      </div>
      {!d.on && <p className="text-amber-800">Drips are switched off for this company.</p>}
      {last ? (
        <div>
          <p>
            <span className="font-medium">{last.sequence.name}</span>{" "}
            <span className="text-gray-600">· {active ? "running" : last.status === "completed" ? "finished" : `stopped${last.stoppedReason ? ` (${last.stoppedReason})` : ""}`}</span>
          </p>
          <ul className="mt-1 space-y-0.5">
            {last.sends.map((s) => (
              <li key={s.id} className="text-gray-700">
                {STATUS[s.status] ?? s.status} {s.status === "pending" ? WHEN.format(s.dueAt) : s.sentAt ? WHEN.format(s.sentAt) : ""}: {s.step.name}
                {s.note && s.status !== "pending" ? <span className="text-gray-500"> ({s.note})</span> : null}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="text-gray-600">No drip on this {card.dealId ? "deal" : "job"}.</p>
      )}
      <div className="flex flex-wrap gap-2">
        {active && (
          <ActionButton action={stopDripAction.bind(null, card)} ask="Stop this drip? Nothing more from it will be sent.">
            Stop drip
          </ActionButton>
        )}
        {startable.length > 0 && (
          <FormDialog button={active ? "Change drip" : "Start drip"} title={active ? "Change drip" : "Start drip"} submit="Start" action={startDripAction.bind(null, card)}>
            <label className="block">
              <span className="label">Sequence</span>
              <select name="sequenceId" className="input mt-1 w-full" defaultValue={startable[0]!.id}>
                {startable.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                    {o.isDefault ? " (default)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <p className="text-xs text-gray-600">Its waits count from now. {active ? "The drip running now stops." : ""}</p>
          </FormDialog>
        )}
      </div>
    </section>
  );
}
