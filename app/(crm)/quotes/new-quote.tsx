"use client";

import { useMemo, useState } from "react";
import { Modal } from "@/lib/client/modal";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";

type Result = { error?: string; ok?: string } | undefined;

/** "+ New Proposal": an existing customer (search) or a new one, and a template. */
export function NewQuote({ action, customers, templates, defaultOpen = false }: { action: (prev: Result, fd: FormData) => Promise<Result>; customers: { id: string; name: string; detail: string }[]; templates: { id: string; name: string; isDefault: boolean }[]; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <>
      <button type="button" className="btn-primary" onClick={() => setOpen(true)}>
        + New Proposal
      </button>
      {open && (
        <Modal title="New proposal" onClose={() => setOpen(false)} wide>
          <NewQuoteForm action={action} customers={customers} templates={templates} onClose={() => setOpen(false)} />
        </Modal>
      )}
    </>
  );
}

function NewQuoteForm({ action, customers, templates, onClose }: { action: (prev: Result, fd: FormData) => Promise<Result>; customers: { id: string; name: string; detail: string }[]; templates: { id: string; name: string; isDefault: boolean }[]; onClose: () => void }) {
  const { state, pending, onSubmit } = useKeepForm<{ error?: string; ok?: string }>(action);
  const [mode, setMode] = useState<"existing" | "new">(customers.length ? "existing" : "new");
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState("");
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (t ? customers.filter((c) => `${c.name} ${c.detail}`.toLowerCase().includes(t)) : customers).slice(0, 8);
  }, [q, customers]);
  return (
    <form onSubmit={onSubmit} className="mt-3 space-y-4">
      <div role="radiogroup" aria-label="Customer" className="flex gap-4 text-sm">
        <label className="flex items-center gap-2">
          <input type="radio" checked={mode === "existing"} onChange={() => setMode("existing")} disabled={!customers.length} /> Existing customer
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={mode === "new"} onChange={() => setMode("new")} /> New customer
        </label>
      </div>
      {mode === "existing" ? (
        <div>
          <label className="block">
            <span className="label">Find the customer</span>
            <input className="input" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone, email or street" autoFocus />
          </label>
          <input type="hidden" name="customerId" value={picked} />
          <ul className="mt-2 max-h-64 divide-y divide-gray-100 overflow-y-auto rounded-md border border-gray-200">
            {matches.map((c) => (
              <li key={c.id}>
                <label className={`flex cursor-pointer items-center gap-3 px-3 py-2 text-sm ${picked === c.id ? "bg-brand/10" : "hover:bg-gray-50"}`}>
                  <input type="radio" name="pick" checked={picked === c.id} onChange={() => setPicked(c.id)} />
                  <span>
                    <span className="font-medium text-gray-900">{c.name}</span>
                    {c.detail && <span className="block text-xs text-gray-500">{c.detail}</span>}
                  </span>
                </label>
              </li>
            ))}
            {!matches.length && <li className="px-3 py-2 text-sm text-gray-500">No match. Pick &quot;New customer&quot; to add them.</li>}
          </ul>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="sm:col-span-2">
            <span className="label">Customer name</span>
            <input name="newName" className="input" required maxLength={200} />
          </label>
          <label>
            <span className="label">Phone</span>
            <input name="newPhone" className="input" type="tel" maxLength={40} />
          </label>
          <label>
            <span className="label">Email</span>
            <input name="newEmail" className="input" type="email" maxLength={200} />
          </label>
          <label className="sm:col-span-2">
            <span className="label">Street</span>
            <input name="newStreet" className="input" maxLength={200} />
          </label>
          <label>
            <span className="label">City</span>
            <input name="newCity" className="input" maxLength={100} />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label>
              <span className="label">State</span>
              <input name="newState" className="input" maxLength={2} defaultValue="OH" />
            </label>
            <label>
              <span className="label">ZIP</span>
              <input name="newZip" className="input" maxLength={10} />
            </label>
          </div>
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          <span className="label">Project name</span>
          <input name="title" className="input" maxLength={200} placeholder="e.g. Kitchen remodel" />
        </label>
        <label>
          <span className="label">Start from</span>
          <select name="templateId" className="input" defaultValue={templates.find((t) => t.isDefault)?.id ?? ""}>
            <option value="">Blank proposal</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                Template: {t.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="text-xs text-gray-500">A new job in Estimating is made for the proposal. Nothing is sent to the customer.</p>
      <ErrorText text={state?.error} />
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary" onClick={onClose}>
          Cancel
        </button>
        <button className="btn-primary" disabled={pending || (mode === "existing" && !picked)}>
          {pending ? "Creating…" : "Create proposal"}
        </button>
      </div>
    </form>
  );
}
