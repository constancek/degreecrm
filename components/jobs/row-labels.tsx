"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionButton } from "@/components/ui/action-button";
import { setJobLabelAction } from "@/app/(crm)/job-extras-actions";
import { Modal } from "@/lib/client/modal";
import { labelClass } from "@/lib/job-label-colors";

export type RowLabel = { id: string; name: string; color: string };

/** Add or remove a job's labels without opening it. */
export function LabelsDialog({ jobId, title, all, on, onClose }: { jobId: string; title: string; all: RowLabel[]; on: string[]; onClose: () => void }) {
  return (
    <Modal title={`Labels on ${title}`} onClose={onClose}>
      <div className="mt-3 space-y-2">
        {all.length === 0 && (
          <p className="text-sm text-gray-600">
            No labels yet.{" "}
            <Link href="/settings?section=labels" className="text-brand underline">
              Set them up in Settings
            </Link>
          </p>
        )}
        <ul className="divide-y">
          {all.map((l) => {
            const has = on.includes(l.id);
            return (
              <li key={l.id} className="flex items-center justify-between gap-3 py-2">
                <span className={`px-2 py-0.5 text-xs font-semibold ring-1 ${labelClass(l.color)}`}>{l.name}</span>
                <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`${has ? "Remove" : "Add"} label ${l.name}`} action={setJobLabelAction.bind(null, jobId, l.id, !has)}>
                  {has ? "Remove" : "Add"}
                </ActionButton>
              </li>
            );
          })}
        </ul>
        <div className="flex justify-end">
          <button type="button" className="btn-primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** The Jobs List's label cell: "+ Label" opens the dialog. */
export function RowLabels({ jobId, title, all, on }: { jobId: string; title: string; all: RowLabel[]; on: string[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="text-xs text-brand hover:underline" aria-label={`Labels on ${title}`} onClick={() => setOpen(true)}>
        {on.length ? "Change" : "+ Label"}
      </button>
      {open && <LabelsDialog jobId={jobId} title={title} all={all} on={on} onClose={() => setOpen(false)} />}
    </>
  );
}
