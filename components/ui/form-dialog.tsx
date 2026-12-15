"use client";

import { useState } from "react";
import { Modal } from "@/lib/client/modal";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";

/** `conflicts`: the server found clashes (double booking). The form lists them and offers "Save anyway", which sends
 * force=1; changing any field first takes the offer back so the check runs again. */
type Result = { error?: string; ok?: string; conflicts?: string[] } | undefined;

/** A button that opens a form in a dialog and closes it once the server says it saved. */
export function FormDialog({ button, title, submit = "Save", className = "btn-secondary", wide, defaultOpen = false, action, children }: { button: string; title: string; submit?: string; className?: string; wide?: boolean; defaultOpen?: boolean; action: (prev: Result, fd: FormData) => Promise<Result>; children: React.ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)}>
        {button}
      </button>
      {open && (
        <Modal title={title} onClose={() => setOpen(false)} wide={wide}>
          <DialogForm action={action} submit={submit} onClose={() => setOpen(false)}>
            {children}
          </DialogForm>
        </Modal>
      )}
    </>
  );
}

export function DialogForm({ action, submit, onClose, children }: { action: (prev: Result, fd: FormData) => Promise<Result>; submit: string; onClose: () => void; children: React.ReactNode }) {
  const { state, pending, onSubmit } = useKeepForm<{ error?: string; ok?: string; conflicts?: string[] }>(action, onClose);
  const [editedAfter, setEditedAfter] = useState<unknown>(null);
  const conflicts = state?.conflicts?.length && editedAfter !== state ? state.conflicts : null;
  return (
    <form onSubmit={onSubmit} onChange={() => state?.conflicts && setEditedAfter(state)} className="mt-3 space-y-4">
      {children}
      <ErrorText text={state?.error} />
      {conflicts && (
        <div role="alert" aria-label="Conflicts" className="border border-amber-400 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">This overlaps with:</p>
          <ul className="mt-1 list-disc pl-5">
            {conflicts.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
          <p className="mt-1">Change the time or the people, or save it anyway.</p>
          <input type="hidden" name="force" value="1" />
        </div>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : conflicts ? "Save anyway" : submit}
        </button>
      </div>
    </form>
  );
}

export function Field({ label, name, wide, ...rest }: { label: string; name: string; wide?: boolean } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className={wide ? "sm:col-span-2" : undefined}>
      <span className="label">{label}</span>
      <input name={name} className="input" {...rest} />
    </label>
  );
}
