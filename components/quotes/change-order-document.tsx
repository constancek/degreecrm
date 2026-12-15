"use client";

// A Bulldog change order as the customer sees it: what changes, what it costs, the new project total, and
// Approve and sign. The office's preview draws the same thing without the button.

import { useCallback, useState, useTransition } from "react";
import { SignaturePad, type SignatureValue } from "@/app/p/[token]/signature-pad";
import { Text } from "@/components/quotes/quote-document";
import { Modal } from "@/lib/client/modal";
import { formatYmd } from "@/lib/format";
import { formatCents, formatRate, lineTotalCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { CHANGE_ORDER_STATUS_LABEL, type ClientChangeOrder } from "@/lib/quote-math";

const usd = (c: number) => formatCents(c, { cents: true });
export type ChangeOrderAccept = (input: { name: string; email: string; esignConsent: true; signature: SignatureValue }) => Promise<{ error?: string } | undefined>;

export function ChangeOrderDocument({ c, base, accept }: { c: ClientChangeOrder; base: string; accept?: ChangeOrderAccept }) {
  const [approving, setApproving] = useState(false);
  const open = c.status === "sent" && Boolean(accept);
  const after = c.contractBeforeCents + c.totals.totalCents;
  return (
    <div className="pb-10">
      {c.accepted && (
        <div role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
          <p className="font-semibold">
            Approved {c.accepted.method === "staff" ? "" : "and signed "}by {c.accepted.signerName} on {new Date(c.accepted.at).toLocaleDateString("en-US", { timeZone: "America/New_York", dateStyle: "long" })}. Thank you!
          </p>
          {c.accepted.hasImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`${base}/signature`} alt={`Signature of ${c.accepted.signerName}`} className="mt-3 h-16 rounded border border-emerald-200 bg-white p-1" />
          )}
        </div>
      )}
      {c.status === "cancelled" && <p className="mb-4 rounded-md bg-gray-100 p-3 text-gray-800">This change order was cancelled. Nothing changes on your project.</p>}
      {c.status !== "cancelled" && (
        <div className="mb-4 flex justify-end">
          <a href={`${base}/pdf`} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            Download Change Order PDF
          </a>
        </div>
      )}

      <article className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        <header className="p-5 text-white sm:p-6" style={{ backgroundColor: c.company.color }}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <p className="text-xl font-semibold">{c.company.name}</p>
            <div className="text-right">
              <span className="inline-flex rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-gray-900">{CHANGE_ORDER_STATUS_LABEL[c.status]}</span>
              <p className="mt-1 text-3xl font-bold">Change Order</p>
            </div>
          </div>
          <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-white/25 pt-4 text-sm">
            <div>
              <dt className="text-xs opacity-75">Number</dt>
              <dd className="font-semibold">{c.number}</dd>
            </div>
            <div>
              <dt className="text-xs opacity-75">Date</dt>
              <dd className="font-semibold">{formatYmd(c.date, new Date(0))}</dd>
            </div>
            <div>
              <dt className="text-xs opacity-75">Proposal #</dt>
              <dd className="font-semibold">{c.proposal.number}</dd>
            </div>
          </dl>
        </header>
        <div className="grid gap-4 border-b border-gray-200 bg-gray-50 p-5 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs text-gray-500">Prepared for</p>
            <p className="font-semibold text-gray-900">{c.customer.name}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Project</p>
            <p className="font-semibold text-gray-900">{c.proposal.title}</p>
            {c.address && <p className="text-gray-600">{c.address}</p>}
          </div>
          <div>
            <p className="text-xs text-gray-500">Company</p>
            <p className="font-semibold text-gray-900">{c.company.name}</p>
            {c.company.phone && <p className="text-gray-600">{formatPhone(c.company.phone)}</p>}
          </div>
        </div>
        <div className="space-y-6 p-5 sm:p-6">
          <section>
            <h2 className="text-lg font-semibold text-gray-900">{c.title}</h2>
            {c.note && (
              <div className="mt-2">
                <Text>{c.note}</Text>
              </div>
            )}
          </section>
          <section aria-label="Changes">
            <ul className="space-y-3">
              {c.items.map((i) => (
                <li key={i.id} className="rounded-lg border border-gray-200 px-4 py-3">
                  <div className="flex items-start justify-between gap-3">
                    <span>
                      <span className="font-semibold text-gray-900">{i.name}</span>
                      {i.qty !== 1 && (
                        <span className="block text-xs text-gray-500">
                          {i.qty} {i.unit || "×"} at {usd(i.unitCents)}
                        </span>
                      )}
                    </span>
                    <span className={`font-semibold whitespace-nowrap ${i.unitCents < 0 ? "text-emerald-700" : "text-gray-900"}`}>{usd(lineTotalCents(i))}</span>
                  </div>
                  {i.description && (
                    <div className="mt-2 border-t border-gray-100 pt-2">
                      <Text>{i.description}</Text>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
          <section aria-label="Change order total">
            <dl className="divide-y divide-gray-100 rounded-lg border border-gray-200 text-sm">
              <div className="flex justify-between px-4 py-3">
                <dt className="text-gray-600">Changes</dt>
                <dd className="font-semibold">{usd(c.totals.subtotalCents)}</dd>
              </div>
              {c.totals.taxCents !== 0 && (
                <div className="flex justify-between px-4 py-3">
                  <dt className="text-gray-600">Tax ({formatRate(c.taxRateBps)})</dt>
                  <dd className="font-semibold">{usd(c.totals.taxCents)}</dd>
                </div>
              )}
              <div className="flex justify-between bg-gray-50 px-4 py-3 text-base" data-testid="co-total">
                <dt className="font-semibold">This change order</dt>
                <dd className="font-bold">{usd(c.totals.totalCents)}</dd>
              </div>
              <div className="flex justify-between px-4 py-3">
                <dt className="text-gray-600">Project total before</dt>
                <dd>{usd(c.contractBeforeCents)}</dd>
              </div>
              <div className="flex justify-between px-4 py-3">
                <dt className="text-gray-600">{c.status === "accepted" ? "Project total with this change" : "New project total if approved"}</dt>
                <dd className="font-semibold">{usd(after)}</dd>
              </div>
            </dl>
          </section>
          {open && (
            <div className="flex justify-end">
              <button type="button" className="rounded-lg bg-emerald-600 px-5 py-3 font-semibold text-white hover:bg-emerald-700" onClick={() => setApproving(true)}>
                Approve change order
              </button>
            </div>
          )}
        </div>
      </article>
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
