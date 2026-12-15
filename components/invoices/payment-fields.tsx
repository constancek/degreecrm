"use client";

import { useState } from "react";
import { PAY_METHODS, PAY_METHOD_LABEL } from "@/lib/invoice-labels";
import type { InvoicePayMethod } from "@/generated/prisma/enums";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";

export type Receivable = { id: string; number: string; customer: string; balanceCents: number; email: string | null; phone: string | null };

/**
 * The fields of a typed-in payment (DripJobs "Receive Payment"): amount, date, method, ref number, note, deposit flag and
 * receipt by email and/or text. With `invoices` it starts with an invoice picker (the list's Receive Payment).
 */
export function PaymentFields({ today, invoice, invoices, methods = PAY_METHODS }: { /** Offered ways to pay (Settings -> App defaults). */ methods?: InvoicePayMethod[]; today: string; invoice?: Omit<Receivable, "id" | "number" | "customer">; invoices?: Receivable[] }) {
  const [pickedId, setPickedId] = useState("");
  const picked = invoices ? invoices.find((i) => i.id === pickedId) : undefined;
  const current = invoice ?? picked;
  const email = current?.email ?? null;
  const phone = current?.phone ?? null;
  return (
    <div className="grid grid-cols-2 gap-3">
      {invoices && (
        <label className="col-span-2">
          <span className="label">Invoice</span>
          <select name="invoiceId" className="input" required value={pickedId} onChange={(e) => setPickedId(e.target.value)}>
            <option value="">Select an invoice to apply payment…</option>
            {invoices.map((i) => (
              <option key={i.id} value={i.id}>
                {i.number}, {i.customer} ({formatCents(i.balanceCents, { cents: true })} owed)
              </option>
            ))}
          </select>
        </label>
      )}
      <label>
        <span className="label">Amount ($)</span>
        <input key={current ? current.balanceCents : "none"} name="amount" inputMode="decimal" className="input" required defaultValue={current ? (current.balanceCents / 100).toFixed(2) : ""} />
      </label>
      <label>
        <span className="label">Received</span>
        <input name="paidOn" type="date" className="input" required max={today} defaultValue={today} />
      </label>
      <label>
        <span className="label">How</span>
        <select name="method" className="input">
          {methods.map((m) => (
            <option key={m} value={m}>
              {PAY_METHOD_LABEL[m]}
            </option>
          ))}
        </select>
      </label>
      <label>
        <span className="label">Check # or note</span>
        <input name="reference" className="input" maxLength={120} />
      </label>
      <label className="col-span-2">
        <span className="label">Note (office only)</span>
        <textarea name="note" className="input" rows={2} maxLength={1000} placeholder="Add an additional note about this payment..." />
      </label>
      <label className="col-span-2 flex items-center gap-2 text-sm">
        <input type="checkbox" name="isDeposit" /> Deposit payment
      </label>
      <label className="col-span-2 flex items-center gap-2 text-sm">
        <input key={`e${email}`} type="checkbox" name="emailReceipt" defaultChecked={Boolean(email)} disabled={!email} />
        {email ? `Email a receipt to ${email}` : current ? "Email a receipt (this customer has no email address)" : "Email a receipt"}
      </label>
      <label className="col-span-2 flex items-center gap-2 text-sm">
        <input key={`t${phone}`} type="checkbox" name="textReceipt" disabled={!phone} />
        {phone ? `Text a receipt to ${formatPhone(phone)}` : current ? "Text a receipt (this customer has no phone number)" : "Text a receipt"}
      </label>
    </div>
  );
}
