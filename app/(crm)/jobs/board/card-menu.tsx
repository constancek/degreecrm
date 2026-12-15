"use client";

import { useState, useTransition } from "react";
import { LabelsDialog, type RowLabel } from "@/components/jobs/row-labels";
import { SendFields, type Composed } from "@/components/messages/send-dialog";
import { DialogForm } from "@/components/ui/form-dialog";
import { Modal } from "@/lib/client/modal";
import { setJobTeamAction } from "../../job-actions";
import { composeInvoiceAction, composeWorkOrderAction, jobNoteAction } from "../../job-extras-actions";
import { sendMessageAction } from "../../message-actions";

type Person = { id: string; name: string };
type Channel = "email" | "sms";
type Open = { kind: "note" | "team" | "labels" } | { kind: "send"; what: "work_order" | "invoice"; channel: Channel; composed: Composed };

/** A job card's menu (DripJobs): send the work order or the invoice, add a note, reassign, change labels. */
export function CardMenu({ job, pms, crews, labels }: { job: { id: string; title: string; pmId: string; crewId: string; labelIds: string[]; invoice: { id: string; number: string } | null }; pms: Person[]; crews: Person[]; labels: RowLabel[] }) {
  const [menu, setMenu] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const close = () => setOpen(null);
  const pick = (o: Open) => {
    setMenu(false);
    setError("");
    setOpen(o);
  };
  const send = (what: "work_order" | "invoice", channel: Channel) =>
    start(async () => {
      setMenu(false);
      setError("");
      const r = what === "invoice" ? await composeInvoiceAction(job.invoice!.id, channel) : await composeWorkOrderAction(job.id, channel);
      if ("composed" in r && r.composed) setOpen({ kind: "send", what, channel, composed: r.composed });
      else setError(("error" in r && r.error) || "That can't be sent");
    });
  const item = "block w-full px-3 py-2 text-left text-sm hover:bg-gray-50";
  const noun = open?.kind === "send" ? (open.what === "invoice" ? `invoice ${job.invoice?.number}` : "work order") : "";
  return (
    <div
      className="relative"
      onKeyDown={(e) => e.key === "Escape" && setMenu(false)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setMenu(false);
      }}
    >
      <button type="button" className="icon-btn" aria-label={`Actions for ${job.title}`} aria-haspopup="menu" aria-expanded={menu} disabled={pending} onClick={() => setMenu((m) => !m)}>
        <span aria-hidden>⋯</span>
      </button>
      {menu && (
        <div role="menu" aria-label={`Actions for ${job.title}`} className="absolute right-0 z-30 mt-1 w-52 border border-gray-200 bg-white py-1 shadow-lg">
          <button type="button" role="menuitem" className={item} onClick={() => send("work_order", "email")}>
            Email work order
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => send("work_order", "sms")}>
            Text work order
          </button>
          {job.invoice && (
            <>
              <button type="button" role="menuitem" className={item} onClick={() => send("invoice", "email")}>
                Email invoice
              </button>
              <button type="button" role="menuitem" className={item} onClick={() => send("invoice", "sms")}>
                Text invoice
              </button>
            </>
          )}
          <button type="button" role="menuitem" className={item} onClick={() => pick({ kind: "note" })}>
            Add note
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => pick({ kind: "team" })}>
            Reassign
          </button>
          <button type="button" role="menuitem" className={item} onClick={() => pick({ kind: "labels" })}>
            Labels
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="absolute right-0 z-20 w-56 border border-red-200 bg-white p-2 text-xs text-red-700">
          {error}
        </p>
      )}
      {open?.kind === "send" && (
        <Modal title={`${open.channel === "email" ? "Email" : "Text"} the ${noun}`} onClose={close} wide>
          <DialogForm submit="Send" onClose={close} action={sendMessageAction.bind(null, open.what, open.what === "invoice" ? job.invoice!.id : job.id, "/jobs/board")}>
            <SendFields channel={open.channel} composed={open.composed} />
          </DialogForm>
        </Modal>
      )}
      {open?.kind === "note" && (
        <Modal title={`Note on ${job.title}`} onClose={close}>
          <DialogForm submit="Add note" onClose={close} action={jobNoteAction.bind(null, job.id)}>
            <label className="block">
              <span className="label">Note (office only)</span>
              <textarea name="note" className="input" rows={4} maxLength={10_000} required />
            </label>
          </DialogForm>
        </Modal>
      )}
      {open?.kind === "team" && (
        <Modal title={`Reassign ${job.title}`} onClose={close}>
          <DialogForm submit="Save" onClose={close} action={setJobTeamAction.bind(null, job.id)}>
            {(
              [
                ["projectManagerId", "Project manager", job.pmId, pms],
                ["crewId", "Crew", job.crewId, crews],
              ] as const
            ).map(([name, label, value, people]) => (
              <label key={name} className="block">
                <span className="label">{label}</span>
                <select name={name} className="input" defaultValue={value}>
                  <option value="">Nobody</option>
                  {people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </DialogForm>
        </Modal>
      )}
      {open?.kind === "labels" && <LabelsDialog jobId={job.id} title={job.title} all={labels} on={job.labelIds} onClose={close} />}
    </div>
  );
}
