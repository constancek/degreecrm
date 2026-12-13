"use client";

import { useState } from "react";
import { Modal } from "@/lib/client/modal";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";

type Result = { error?: string; ok?: string } | undefined;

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

function DialogForm({ action, submit, onClose, children }: { action: (prev: Result, fd: FormData) => Promise<Result>; submit: string; onClose: () => void; children: React.ReactNode }) {
  const { state, pending, onSubmit } = useKeepForm<{ error?: string; ok?: string }>(action, onClose);
  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-4">
      {children}
      <ErrorText text={state?.error} />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : submit}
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
