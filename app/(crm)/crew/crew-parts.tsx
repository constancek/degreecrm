"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Modal } from "@/lib/client/modal";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { shrinkImage } from "@/lib/client/shrink-image";
import { DOC_KINDS, DOC_LABEL, TRADES } from "@/lib/crew-labels";
import type { PayType, WorkerDocKind, WorkerKind, WorkerStatus } from "@/generated/prisma/enums";
import { addWorkerAction, approveAction, askForChangesAction, deleteFileAction, newLinkAction, revealBankAction, revealTinAction, setActiveAction, updateWorkerAction } from "./actions";

type CompanyOption = { id: string; name: string };
export type WorkerFieldValues = {
  kind: WorkerKind;
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  trade: string;
  payType: PayType;
  payRateCents: number;
  companyIds: string[];
  notes: string;
  street: string;
  city: string;
  state: string;
  zip: string;
};

function WorkerFields({ worker, companies, adding = false }: { worker: Partial<WorkerFieldValues> & { companyIds: string[] }; companies: CompanyOption[]; adding?: boolean }) {
  const [payType, setPayType] = useState<PayType>(worker.payType ?? "day");
  const [kind, setKind] = useState<WorkerKind>(worker.kind ?? "day_laborer");
  const employee = kind === "employee";
  const rateLabel = { day: "Day rate ($)", hourly: employee ? "Hourly wage before burden ($)" : "Hourly rate ($)", job: "Usual job price ($, optional)" }[payType];
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2">
        <label>
          <span className="label">First name</span>
          <input name="firstName" className="input" defaultValue={worker.firstName} />
        </label>
        <label>
          <span className="label">Last name</span>
          <input name="lastName" className="input" defaultValue={worker.lastName} />
        </label>
        <label>
          <span className="label">Mobile number</span>
          <input name="phone" type="tel" className="input" defaultValue={worker.phone} />
        </label>
        <label>
          <span className="label">Email (optional)</span>
          <input name="email" type="email" className="input" defaultValue={worker.email} />
        </label>
        <label>
          <span className="label">Type</span>
          <select name="kind" className="input" value={kind}
            onChange={(e) => {
              setKind(e.target.value as WorkerKind);
              setPayType(e.target.value === "sub" ? "job" : e.target.value === "employee" ? "hourly" : "day");
            }}
          >
            <option value="day_laborer">Day laborer</option>
            <option value="sub">1099 subcontractor</option>
            <option value="employee">Employee (on payroll)</option>
          </select>
        </label>
        <label>
          <span className="label">Trade</span>
          <input name="trade" className="input" list="trades" defaultValue={worker.trade} />
          <datalist id="trades">
            {TRADES.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </label>
        <label>
          <span className="label">How they&apos;re paid</span>
          <select name="payType" className="input" value={payType} onChange={(e) => setPayType(e.target.value as PayType)}>
            <option value="day">Day rate</option>
            <option value="hourly">Hourly</option>
            {!employee && <option value="job">Per job</option>}
          </select>
        </label>
        <label>
          <span className="label">{rateLabel}</span>
          <input name="payRate" inputMode="decimal" className="input" defaultValue={worker.payRateCents ? (worker.payRateCents / 100).toFixed(2) : ""} />
        </label>
      </div>
      {employee && (
        <div className="grid gap-4 sm:grid-cols-[2fr_1fr_5rem_6rem]">
          <label>
            <span className="label">Address (optional)</span>
            <input name="street" className="input" defaultValue={worker.street} />
          </label>
          <label>
            <span className="label">City</span>
            <input name="city" className="input" defaultValue={worker.city} />
          </label>
          <label>
            <span className="label">State</span>
            <input name="state" className="input" defaultValue={worker.state} />
          </label>
          <label>
            <span className="label">ZIP</span>
            <input name="zip" inputMode="numeric" className="input" defaultValue={worker.zip} />
          </label>
        </div>
      )}
      <fieldset>
        <legend className="label">Works for</legend>
        <div className="flex flex-wrap gap-4">
          {companies.map((c) => (
            <label key={c.id} className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
              <input type="checkbox" name="companyIds" value={c.id} defaultChecked={worker.companyIds.includes(c.id)} className="size-4" />
              {c.name}
            </label>
          ))}
        </div>
        {employee ? (
          <p className="mt-1 text-xs text-gray-600">No contractor paperwork or crew payments: payroll pays them. Their logged hours count in job costs, with the burden from Settings → Job costing.</p>
        ) : (
          companies.length > 1 && <p className="mt-1 text-xs text-gray-500">They sign one agreement for each company.</p>
        )}
      </fieldset>
      <label className="block">
        <span className="label">Office notes (they don&apos;t see these)</span>
        <textarea name="notes" rows={2} className="input" defaultValue={worker.notes} />
      </label>
      {adding && !employee && (
        <label className="flex items-center gap-2 text-sm pointer-coarse:min-h-11">
          <input type="checkbox" name="sendText" defaultChecked className="size-4" />
          Text them the link now
        </label>
      )}
    </>
  );
}

function LinkBox({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2">
      <input readOnly value={link} aria-label="Their private link" className="input font-mono text-xs" onFocus={(e) => e.target.select()} />
      <button
        type="button"
        className="btn-secondary shrink-0"
        onClick={async () => {
          await navigator.clipboard.writeText(link);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? "Copied" : "Copy link"}
      </button>
    </div>
  );
}

export function InviteForm(props: { companies: CompanyOption[]; currentId: string }) {
  const [n, setN] = useState(0);
  return <InviteFormInner key={n} {...props} onReset={() => setN(n + 1)} />;
}

function InviteFormInner({ companies, currentId, onReset }: { companies: CompanyOption[]; currentId: string; onReset: () => void }) {
  const { state, pending, onSubmit } = useKeepForm(addWorkerAction);
  if (state?.workerId) {
    return (
      <div className="card mt-4 space-y-4 p-4">
        <h2 className="font-semibold">{state.sent ? "Added, and their link is on its way" : "Added"}</h2>
        {!state.sent && state.link && <p className="text-sm text-gray-700">{state.reason ? `Not texted: ${state.reason}. ` : ""}Copy the link and send it to them.</p>}
        {state.link && <LinkBox link={state.link} />}
        <div className="flex gap-2">
          <Link href={`/crew/${state.workerId}`} className="btn-primary">
            Open their page
          </Link>
          <button type="button" className="btn-secondary" onClick={onReset}>
            Add another
          </button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={onSubmit} className="card mt-4 space-y-4 p-4">
      <WorkerFields worker={{ companyIds: [currentId] }} companies={companies} adding />
      <ErrorText text={state?.error} />
      <button className="btn-primary" disabled={pending}>
        {pending ? "Saving…" : "Add crew member"}
      </button>
    </form>
  );
}

export function EditWorkerButton({ id, worker, companies }: { id: string; worker: WorkerFieldValues; companies: CompanyOption[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Edit
      </button>
      {open && <EditDialog id={id} worker={worker} companies={companies} onClose={() => setOpen(false)} />}
    </>
  );
}

function EditDialog({ id, worker, companies, onClose }: { id: string; worker: WorkerFieldValues; companies: CompanyOption[]; onClose: () => void }) {
  const { state, pending, onSubmit } = useKeepForm(updateWorkerAction.bind(null, id), onClose);
  return (
    <Modal title={`Edit ${worker.firstName} ${worker.lastName}`} onClose={onClose} wide>
      <form onSubmit={onSubmit} className="mt-3 space-y-4">
        <WorkerFields worker={worker} companies={companies} />
        <ErrorText text={state?.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={pending}>
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

const STATUS_TEXT: Record<WorkerStatus, string> = {
  invited: "They haven't started their paperwork.",
  in_progress: "They're filling it out.",
  submitted: "Their paperwork is in. Look it over, then approve it or ask for changes.",
  needs_changes: "Waiting on them to fix:",
  approved: "Approved.",
  inactive: "Inactive. Their link is turned off.",
};

export function ReviewBar({ id, status, link, reviewNote, ready }: { id: string; status: WorkerStatus; link: string | null; reviewNote: string; ready: boolean }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState("");
  const [sendText, setSendText] = useState(true);
  const run = <T,>(fn: () => Promise<{ error: string } | { error?: undefined; value: T }>, done: (v: T) => string) =>
    start(async () => {
      const r = await fn();
      setError(r.error ?? "");
      setMsg(r.error === undefined ? done(r.value) : "");
    });
  const textResult = (r: { sent: boolean; reason?: string }) => (r.sent ? "Link texted." : `New link ready below, but not texted: ${r.reason ?? "you chose not to"}.`);

  if (status === "inactive")
    return (
      <section className="card flex flex-wrap items-center gap-2 p-4">
        <p className="mr-auto text-sm">{STATUS_TEXT.inactive}</p>
        <button type="button" className="btn-secondary" disabled={pending} onClick={() => run(() => setActiveAction(id, true), () => "")}>
          Reactivate
        </button>
        <ErrorText text={error} />
      </section>
    );
  return (
    <section className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <p className="mr-auto text-sm">
          {STATUS_TEXT[status]} {status === "needs_changes" && reviewNote}
        </p>
        {status !== "approved" && (
          <button type="button" className="btn-primary" disabled={pending || !ready} onClick={() => run(() => approveAction(id), () => "")}>
            Approve
          </button>
        )}
        <button type="button" className="btn-secondary" disabled={pending} onClick={() => setAsking(!asking)} aria-expanded={asking}>
          Ask for changes
        </button>
        <button type="button" className="btn-secondary" disabled={pending} onClick={() => run(() => newLinkAction(id, true), textResult)}>
          Text a new link
        </button>
        <button
          type="button"
          className="btn-secondary"
          disabled={pending}
          onClick={() => {
            if (confirm("Deactivate? Their link stops working and they leave the crew list. Their paperwork is kept.")) run(() => setActiveAction(id, false), () => "");
          }}
        >
          Deactivate
        </button>
      </div>
      {!ready && status !== "approved" && <p className="text-xs text-gray-500">You can approve once the required items on the right are done.</p>}
      {asking && (
        <div className="space-y-2">
          <label className="block">
            <span className="label">What needs fixing?</span>
            <textarea className="input" rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="The ID photo is blurry. Please retake it in better light." />
          </label>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="size-4" checked={sendText} onChange={(e) => setSendText(e.target.checked)} />
              Text it to them with their link
            </label>
            <button
              type="button"
              className="btn-primary ml-auto"
              disabled={pending || !note.trim()}
              onClick={() =>
                run(
                  () => askForChangesAction(id, note, sendText),
                  (r) => {
                    setAsking(false);
                    setNote("");
                    return r ? (r.sent ? "Texted." : `Saved, but not texted: ${r.reason}. Copy their link below.`) : "Saved.";
                  },
                )
              }
            >
              {sendText ? "Save and text" : "Save"}
            </button>
          </div>
        </div>
      )}
      {msg && (
        <p role="status" className="text-sm">
          {msg}
        </p>
      )}
      <ErrorText text={error} />
      {link && <LinkBox link={link} />}
    </section>
  );
}

/** Masked number with a logged "Show". Owner only (the server checks too). */
export function Reveal({ id, what, masked }: { id: string; what: "tin" | "bank"; masked: string }) {
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const show = () =>
    start(async () => {
      if (what === "tin") {
        const r = await revealTinAction(id);
        if (r.error === undefined) setText(r.value);
        else setError(r.error);
      } else {
        const r = await revealBankAction(id);
        if (r.error === undefined) setText(`Routing ${r.value.routing}, account ${r.value.account}`);
        else setError(r.error);
      }
    });
  return (
    <span className="tabular-nums">
      {text ?? masked}{" "}
      <button type="button" className="text-xs text-gray-500 underline" disabled={pending} onClick={() => (text ? setText(null) : show())}>
        {text ? "Hide" : "Show"}
      </button>
      <ErrorText text={error} />
    </span>
  );
}

export function DeleteFileButton({ workerId, docId }: { workerId: string; docId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <>
      <button
        type="button"
        className="text-xs text-gray-500 underline hover:text-red-700"
        disabled={pending}
        onClick={() => {
          if (confirm("Delete this file? This can't be undone.")) start(async () => setError((await deleteFileAction(workerId, docId)).error ?? ""));
        }}
      >
        Delete
      </button>
      <ErrorText text={error} />
    </>
  );
}

export function AddFileButton({ workerId }: { workerId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Add file
      </button>
      {open && <AddFileDialog workerId={workerId} onClose={() => setOpen(false)} />}
    </>
  );
}

function AddFileDialog({ workerId, onClose }: { workerId: string; onClose: () => void }) {
  const router = useRouter();
  const [kind, setKind] = useState<WorkerDocKind>("coi");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const text = (name: string, label: string) => (
    <label className="block">
      <span className="label">{label}</span>
      <input name={name} className="input" />
    </label>
  );
  return (
    <Modal title="Add file" onClose={onClose}>
      <form
        className="mt-3 space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          const fd = new FormData(e.currentTarget);
          setBusy(true);
          setError("");
          try {
            const f = fd.get("file");
            if (f instanceof File && f.size) fd.set("file", await shrinkImage(f));
            const res = await fetch(`/crew/${workerId}/files`, { method: "POST", body: fd });
            if (!res.ok) return setError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Upload failed");
            onClose();
            router.refresh();
          } catch {
            setError("Upload failed. Check your connection and try again.");
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="block">
          <span className="label">What is it?</span>
          <select name="kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as WorkerDocKind)}>
            {DOC_KINDS.map((k) => (
              <option key={k} value={k}>
                {DOC_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        {kind === "coi" && text("carrier", "Insurance company")}
        {(kind === "coi" || kind === "wc_cert") && text("policyNumber", "Policy number")}
        {kind === "license" && text("licenseNumber", "License number")}
        {kind === "license" && text("licenseState", "State")}
        {kind === "other" && text("note", "Description")}
        {!kind.startsWith("id_") && kind !== "other" && (
          <label className="block">
            <span className="label">Expires</span>
            <input name="expiresOn" type="date" className="input" />
          </label>
        )}
        <label className="block">
          <span className="label">Photo or PDF</span>
          <input name="file" type="file" accept="image/*,application/pdf" className="block w-full text-sm" />
        </label>
        <ErrorText text={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={busy}>
            {busy ? "Uploading…" : "Upload"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** Employees: no paperwork to review, only on or off the list. */
export function EmployeeBar({ id, active }: { id: string; active: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <section className="card flex flex-wrap items-center gap-2 p-4">
      <p className="mr-auto text-sm">{active ? "Employee, paid through payroll. Their logged hours count in job costs; there's no contractor paperwork." : "Inactive: not on the crew list."}</p>
      <button type="button" className="btn-secondary" disabled={pending} onClick={() => (!active || confirm("Deactivate? They leave the crew list. Their logged hours stay.")) && start(async () => setError((await setActiveAction(id, !active)).error ?? ""))}>
        {active ? "Deactivate" : "Reactivate"}
      </button>
      <ErrorText text={error} />
    </section>
  );
}
