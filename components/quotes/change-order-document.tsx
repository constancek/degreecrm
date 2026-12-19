"use client";

// A Bulldog change order as the customer sees it: what changes, what it costs, the new project total, and
// Approve and sign. The office's preview draws the same thing without the button.

import { useCallback, useState, useTransition } from "react";
import { SignaturePad, type SignatureValue } from "@/app/p/[token]/signature-pad";
import { ChangeOrderCard } from "@/components/quotes/change-order-card";
import { IconCheckCircle, IconDownload } from "@/components/portal/icons";
import { Modal } from "@/lib/client/modal";
import { formatCents } from "@/lib/money";
import type { ClientChangeOrder } from "@/lib/quote-math";

const usd = (c: number) => formatCents(c, { cents: true });
export type ChangeOrderAccept = (input: { name: string; email: string; esignConsent: true; signature: SignatureValue }) => Promise<{ error?: string } | undefined>;

export function ChangeOrderDocument({ c, base, accept }: { c: ClientChangeOrder; base: string; accept?: ChangeOrderAccept }) {
  const [approving, setApproving] = useState(false);
  const open = c.status === "sent" && Boolean(accept);
  return (
    <div className="space-y-4 pb-10">
      {c.status !== "cancelled" && (
        <div className="flex justify-end">
          <a href={`${base}/pdf`} className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <IconDownload /> Download Change Order PDF
          </a>
        </div>
      )}
      {c.accepted && (
        <p role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 font-semibold text-emerald-900">
          Approved {c.accepted.method === "staff" ? "" : "and signed "}by {c.accepted.signerName} on {new Date(c.accepted.at).toLocaleDateString("en-US", { timeZone: "America/New_York", dateStyle: "long" })}. Thank you!
        </p>
      )}
      {c.status === "cancelled" && <p className="rounded-xl bg-gray-100 p-3 text-gray-800">This change order was cancelled. Nothing changes on your project.</p>}
      <ChangeOrderCard
        c={c}
        base={base}
        showTitle
        approve={
          open ? (
            <button type="button" className="flex items-center gap-2 rounded-lg bg-emerald-500 px-5 py-2.5 font-semibold text-white shadow-sm hover:bg-emerald-600" onClick={() => setApproving(true)}>
              <IconCheckCircle /> Approve change order
            </button>
          ) : undefined
        }
      />
      {approving && accept && <ApproveDialog c={c} onClose={() => setApproving(false)} onSubmit={accept} />}
    </div>
  );
}

/** Approve and sign from the proposal's own page. */
export function ApproveChangeOrderButton({ c, accept }: { c: ClientChangeOrder; accept: ChangeOrderAccept }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-700" aria-label={`Approve change order ${c.number}`} onClick={() => setOpen(true)}>
        Approve
      </button>
      {open && <ApproveDialog c={c} onClose={() => setOpen(false)} onSubmit={accept} />}
    </>
  );
}

function ApproveDialog({ c, onClose, onSubmit }: { c: ClientChangeOrder; onClose: () => void; onSubmit: ChangeOrderAccept }) {
  const [name, setName] = useState(c.customer.name);
  const [email, setEmail] = useState(c.customer.email);
  const [consent, setConsent] = useState(false);
  const [signature, setSignature] = useState<SignatureValue | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const onSig = useCallback((v: SignatureValue | null) => setSignature(v), []);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!signature) return setError("Please sign in the box");
    if (!consent) return setError("Please tick the box to sign electronically");
    start(async () => {
      const r = await onSubmit({ name, email, esignConsent: true, signature });
      if (r?.error) setError(r.error);
      else onClose();
    });
  };
  return (
    <Modal title="Approve change order" onClose={onClose} wide>
      <form onSubmit={submit} className="mt-3 space-y-4">
        <p className="rounded-lg bg-gray-50 p-3 text-sm">
          Change order {c.number} on proposal {c.proposal.number}: <span className="font-semibold">{usd(c.totals.totalCents)}</span>. The project total becomes{" "}
          <span className="font-semibold">{usd(c.contractBeforeCents + c.totals.totalCents)}</span>.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <span className="label">Full name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} autoComplete="name" />
          </label>
          <label>
            <span className="label">Email (for your copy)</span>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="email" />
          </label>
        </div>
        <SignaturePad name={name} onChange={onSig} />
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>I approve this change to my project and agree to sign electronically; my electronic signature is as valid as a signature on paper.</span>
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60" disabled={pending}>
            {pending ? "Approving…" : "Approve and sign"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
