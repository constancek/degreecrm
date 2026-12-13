"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import * as I from "@/components/ui/icons";
import { Modal } from "@/lib/client/modal";
import { finalInvoiceAction, visitStatusAction } from "@/app/(crm)/ops-actions";
import { setJobStatusAction } from "@/app/(crm)/job-actions";
import type { RemodelStatus } from "@/lib/job-labels";

type StatusStep = "en_route" | "in_progress" | "done";
export type ProgressAction =
  | { kind: "status"; visitId: string; status: StatusStep; title: string; body: string; canText: boolean }
  | { kind: "invoice"; jobId: string }
  | { kind: "remodel"; jobId: string; status: RemodelStatus; title: string; body: string }
  | { kind: "anchor"; href: string };
export type ProgressStep = { key: string; label: string; done: boolean; at?: string; note?: string; action?: ProgressAction };

const ICONS: Record<string, (p: { className?: string }) => React.ReactElement> = {
  estimating: I.InvoiceIcon,
  scheduled: I.CalendarIcon,
  in_progress: I.PlayIcon,
  completed: I.Check,
  invoiced: I.InvoiceIcon,
  paid: I.DollarIcon,
  schedule: I.CalendarIcon,
  omw: I.TruckIcon,
  start: I.PlayIcon,
  finish: I.Check,
  invoice: I.InvoiceIcon,
  pay: I.DollarIcon,
};

/** The row of steps across the top of a job, like field-service apps: each shows when it happened, the next one can be pressed. */
export function JobProgress({ steps }: { steps: ProgressStep[] }) {
  const next = steps.findIndex((s) => !s.done);
  const [open, setOpen] = useState<ProgressStep | null>(null);
  return (
    <nav aria-label="Job progress" className="card overflow-x-auto px-2 py-4">
      <ol className="flex min-w-[560px] items-start">
        {steps.map((s, i) => {
          const Icon = ICONS[s.key] ?? I.Check;
          const isNext = i === next;
          const clickable = Boolean(s.action) && !s.done;
          const circle = `flex size-11 items-center justify-center rounded-full border-2 transition ${s.done ? "border-brand bg-brand text-white" : isNext ? "border-brand bg-white text-brand" : "border-gray-300 bg-white text-gray-400"}`;
          const inner = (
            <>
              <span className={circle}>
                <Icon className="size-5" />
              </span>
              <span className={`mt-2 text-xs font-semibold tracking-wide uppercase ${s.done || isNext ? "text-brand" : "text-gray-500"}`}>{s.label}</span>
              {s.at && <span className="mt-0.5 text-[11px] leading-tight text-gray-600">{s.at}</span>}
              {s.note && <span className="mt-0.5 text-[11px] leading-tight text-gray-500 italic">{s.note}</span>}
            </>
          );
          return (
            <li key={s.key} className="relative flex flex-1 flex-col items-center text-center">
              {i > 0 && <span aria-hidden className={`absolute top-[22px] right-1/2 left-[-50%] -z-0 h-0.5 ${steps[i - 1]!.done ? "bg-brand" : "bg-gray-200"}`} />}
              <span className="relative z-10 flex flex-col items-center px-1">
                {clickable ? (
                  s.action!.kind === "anchor" ? (
                    <a href={s.action!.href} className="flex flex-col items-center rounded-md p-1 hover:bg-brand/10">
                      {inner}
                    </a>
                  ) : (
                    <button type="button" onClick={() => setOpen(s)} className="flex flex-col items-center rounded-md p-1 hover:bg-brand/10" aria-label={`${s.label} — mark it now`}>
                      {inner}
                    </button>
                  )
                ) : (
                  <span className="flex flex-col items-center p-1" aria-current={isNext ? "step" : undefined}>
                    {inner}
                    {s.done && <span className="sr-only">(done)</span>}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
      {open?.action && open.action.kind !== "anchor" && <StepDialog step={open} action={open.action} onClose={() => setOpen(null)} />}
    </nav>
  );
}

function StepDialog({ step, action, onClose }: { step: ProgressStep; action: Exclude<ProgressAction, { kind: "anchor" }>; onClose: () => void }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState(false);
  const title = action.kind === "invoice" ? "Create the final invoice" : action.title;
  return (
    <Modal title={title} onClose={onClose}>
      <p className="mt-2 text-sm text-gray-700">
        {action.kind === "invoice" ? "Bills the balance in QuickBooks and emails it to the customer. The job page shows the link once it's made." : action.body}
      </p>
      {action.kind === "status" && action.status === "en_route" && action.canText && (
        <label className="mt-3 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={text} onChange={(e) => setText(e.target.checked)} className="size-4" />
          Text the customer that the tech is on the way
        </label>
      )}
      {error && <p className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className="btn-primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = action.kind === "status" ? await visitStatusAction(action.visitId, action.status, text) : action.kind === "remodel" ? await setJobStatusAction(action.jobId, action.status) : await finalInvoiceAction(action.jobId);
              if (r?.error) setError(r.error);
              else {
                onClose();
                router.refresh();
              }
            })
          }
        >
          {pending ? "Saving…" : step.label}
        </button>
      </div>
    </Modal>
  );
}
