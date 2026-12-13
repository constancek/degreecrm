"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { deletePaymentAction, recordPaymentAction } from "../work-actions";
import { Modal } from "@/lib/client/modal";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { PAYOUT_LABEL } from "@/lib/crew-labels";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import type { CrewOption } from "@/lib/services/work";
import type { PayoutMethod } from "@/generated/prisma/enums";

const money = (c: number) => formatCents(c, { cents: true });

function PaymentFields({ method, today }: { method: PayoutMethod | null; today: string }) {
  return (
    <div className="grid gap-3 sm:grid-cols-3">
      <label>
        <span className="label">Paid on</span>
        <input name="paidOn" type="date" className="input" defaultValue={today} max={today} />
      </label>
      <label>
        <span className="label">How</span>
        <select name="method" className="input" defaultValue={method ?? "zelle"}>
          {Object.entries(PAYOUT_LABEL).map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="label">Check or confirmation number</span>
        <input name="reference" className="input" />
      </label>
    </div>
  );
}

type Person = { id: string; name: string; method: PayoutMethod | null; payTo: string; warning: string; entries: { id: string; date: string; job: string; line: string; note: string; amountCents: number }[] };

export function PayPerson({ companyId, person, today, canPay }: { companyId: string; person: Person; today: string; canPay: boolean }) {
  // Entries logged since the page opened start out picked; unpicked ones are remembered by id.
  const [skipped, setSkipped] = useState<string[]>([]);
  const { state, pending, onSubmit } = useKeepForm(recordPaymentAction.bind(null, companyId));
  const total = person.entries.filter((e) => !skipped.includes(e.id)).reduce((s, e) => s + e.amountCents, 0);
  return (
    <form onSubmit={onSubmit} className="card space-y-3 p-4" aria-label={`Pay ${person.name}`}>
      <input type="hidden" name="workerId" value={person.id} />
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-semibold">
          <Link href={`/crew/${person.id}`} className="hover:underline">
            {person.name}
          </Link>
        </h2>
        <span className="text-sm text-gray-600">{person.payTo || "They haven't said how they want to be paid"}</span>
      </div>
      {person.warning && <p className="text-sm text-red-700">{person.warning}</p>}
      <ul className="divide-y text-sm">
        {person.entries.map((e) => (
          <li key={e.id}>
            <label className="flex items-center gap-3 py-2">
              {canPay && <input type="checkbox" name="entryIds" value={e.id} className="size-4 shrink-0" checked={!skipped.includes(e.id)} onChange={(x) => setSkipped(x.target.checked ? skipped.filter((i) => i !== e.id) : [...skipped, e.id])} />}
              <span className="w-16 text-gray-600">{formatYmd(e.date)}</span>
              <span className="min-w-0">
                {e.job}
                <span className="block text-xs text-gray-500">{[e.line, e.note].filter(Boolean).join(" · ")}</span>
              </span>
              <span className="ml-auto tabular-nums">{money(e.amountCents)}</span>
            </label>
          </li>
        ))}
      </ul>
      {canPay ? (
        <>
          <PaymentFields method={person.method} today={today} />
          <ErrorText text={state?.error} />
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn-primary" disabled={pending || total === 0}>
              {pending ? "Saving…" : `Record ${money(total)} paid`}
            </button>
            <span className="text-xs text-gray-500">This keeps the record. Send the money yourself.</span>
          </div>
        </>
      ) : (
        <p className="text-sm font-medium">Total {money(total)}</p>
      )}
    </form>
  );
}

/** A payment that isn't for logged work: an advance, or what was paid before using this app. */
export function OtherPaymentButton({ companyId, crew, today }: { companyId: string; crew: CrewOption[]; today: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Record another payment
      </button>
      {open && <OtherPaymentDialog companyId={companyId} crew={crew} today={today} onClose={() => setOpen(false)} />}
    </>
  );
}

function OtherPaymentDialog({ companyId, crew, today, onClose }: { companyId: string; crew: CrewOption[]; today: string; onClose: () => void }) {
  const { state, pending, onSubmit } = useKeepForm(recordPaymentAction.bind(null, companyId), onClose);
  return (
    <Modal title="Record another payment" onClose={onClose} wide>
      <p className="mt-1 text-sm text-gray-600">For an advance, or money you paid before using this app, so the year&apos;s 1099 total is right.</p>
      <form onSubmit={onSubmit} className="mt-3 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <span className="label">Who</span>
            <select name="workerId" className="input">
              <option value="">Pick someone</option>
              {crew.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="label">Amount ($)</span>
            <input name="amount" inputMode="decimal" className="input" />
          </label>
        </div>
        <PaymentFields method={null} today={today} />
        <label className="block">
          <span className="label">Note</span>
          <input name="note" className="input" />
        </label>
        <ErrorText text={state?.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={pending}>
            {pending ? "Saving…" : "Save payment"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function DeletePaymentButton({ id, label }: { id: string; label: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  return (
    <>
      <button type="button" className="text-xs text-gray-500 underline hover:text-red-700" aria-label={`Delete payment: ${label}`} disabled={pending} onClick={() => confirm(`Delete this payment record (${label})? Its work goes back to unpaid.`) && start(async () => setError((await deletePaymentAction(id)).error ?? ""))}>
        Delete
      </button>
      <ErrorText text={error} />
    </>
  );
}
