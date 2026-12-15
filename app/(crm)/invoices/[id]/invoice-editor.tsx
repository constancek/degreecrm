"use client";

import { useEffect, useState, useTransition } from "react";
import { formatCents, formatRate, lineTotalCents, parseDollars, parseRate, percentOf } from "@/lib/money";
import { lineTaxCents } from "@/lib/invoice-labels";
import { saveInvoiceAction } from "../../invoice-actions";

type Inv = { id: string; version: number; sent: boolean; title: string; issuedOn: string; dueOn: string; taxCents: number; taxBps: number | null; notes: string; lateFeeCents: number; discountCents: number; items: { id: string; description: string; details: string; qty: number; unitCents: number; taxable: boolean }[] };
type Product = { id: string; name: string; description: string; unitCents: number; taxable: boolean };
type Line = { key: string; description: string; details: string; qty: string; price: string; taxable: boolean };

let nextKey = 0;
const blank = (): Line => ({ key: `new-${nextKey++}`, description: "", details: "", qty: "1", price: "", taxable: true });
const show = (cents: number) => (cents ? (cents / 100).toFixed(2) : "");
/** Blank is zero; null means it isn't a number, so it gets flagged instead of saved as $0. */
const money = (s: string) => (s.trim() ? parseDollars(s) : 0);
const quantity = (s: string) => (/^\d+(\.\d+)?$/.test(s.trim()) ? Number(s) : null);

/** One payment of the approved proposal's schedule; `on` = the invoice it's already on. */
type SchedulePayment = { label: string; cents: number; line: string; on: string | null };

export function InvoiceEditor({ inv, contractCents, leftToBillCents, products = [], schedule = [] }: { inv: Inv; contractCents: number; leftToBillCents: number; products?: Product[]; schedule?: SchedulePayment[] }) {
  const [h, setH] = useState({ title: inv.title, issuedOn: inv.issuedOn, dueOn: inv.dueOn, tax: show(inv.taxCents), rate: inv.taxBps == null ? "" : formatRate(inv.taxBps).replace("%", ""), notes: inv.notes });
  const [lines, setLines] = useState<Line[]>(() => (inv.items.length ? inv.items.map((i) => ({ key: i.id, description: i.description, details: i.details, qty: String(i.qty), price: show(i.unitCents), taxable: i.taxable })) : [{ ...blank(), key: "first" }]));
  const [percent, setPercent] = useState("");
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    // The send buttons sit outside this editor and check this, so the customer never gets a half-edited invoice.
    document.body.dataset.unsavedInvoice = "1";
    return () => {
      window.removeEventListener("beforeunload", warn);
      delete document.body.dataset.unsavedInvoice;
    };
  }, [dirty]);

  const head = (k: keyof typeof h, v: string) => {
    setH((o) => ({ ...o, [k]: v }));
    setDirty(true);
  };
  const line = (key: string, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    setDirty(true);
  };
  const add = (description: string, cents: number, more: Partial<Line> = {}) => {
    setLines((ls) => [...ls.filter((l) => l.description.trim() || l.price.trim()), { ...blank(), description, price: show(cents), ...more }]);
    setDirty(true);
    setError("");
  };
  const lineCents = (l: Line) => lineTotalCents({ qty: quantity(l.qty) ?? 0, unitCents: money(l.price) ?? 0 });
  const subtotal = lines.reduce((s, l) => s + lineCents(l), 0);
  // A tax rate works the tax out from the taxable lines (the server does the same); no rate = the typed amount.
  const rateBps = h.rate.trim() ? parseRate(h.rate) : null;
  const taxCents = h.rate.trim() ? (rateBps == null ? 0 : lineTaxCents(lines.map((l) => ({ qty: quantity(l.qty) ?? 0, unitCents: money(l.price) ?? 0, taxable: l.taxable })), rateBps)) : (money(h.tax) ?? 0);
  const total = subtotal + taxCents + inv.lateFeeCents - inv.discountCents;

  function addPercent() {
    const p = Number(percent);
    if (!(p > 0 && p <= 100)) return setError("Enter a percent from 1 to 100");
    add(`${p}% of the ${formatCents(contractCents)} contract`, percentOf(contractCents, p));
    setPercent("");
  }

  function save() {
    const typedTax = h.rate.trim() ? 0 : money(h.tax);
    if (typedTax == null) return setError("Sales tax isn't a dollar amount");
    if (h.rate.trim() && rateBps == null) return setError("The tax rate isn't a percent (like 7.8)");
    const items: { description: string; details: string; qty: number; unitCents: number; taxable: boolean }[] = [];
    for (const l of lines) {
      const name = l.description.trim() || "A line with no description";
      const unitCents = money(l.price);
      const qty = quantity(l.qty);
      if (unitCents == null) return setError(`${name}: the price isn't a dollar amount`);
      if (qty == null) return setError(`${name}: the quantity isn't a number`);
      items.push({ description: l.description, details: l.details, qty, unitCents, taxable: l.taxable });
    }
    setError("");
    start(async () => {
      const r = await saveInvoiceAction(inv.id, { title: h.title, issuedOn: h.issuedOn, dueOn: h.dueOn, taxCents: typedTax, taxBps: h.rate.trim() ? rateBps : null, notes: h.notes, items }, inv.version);
      // On success the page reloads this editor with the saved version.
      if ("error" in r) setError(r.error);
      else setDirty(false);
    });
  }

  return (
    <fieldset disabled={pending} className="space-y-4">
      <section className="card grid gap-4 p-4 sm:grid-cols-4">
        <label className="sm:col-span-2">
          <span className="label">What it&apos;s for</span>
          <input className="input" value={h.title} maxLength={200} onChange={(e) => head("title", e.target.value)} />
        </label>
        <label>
          <span className="label">Invoice date</span>
          <input type="date" className="input" value={h.issuedOn} onChange={(e) => head("issuedOn", e.target.value)} />
        </label>
        <label>
          <span className="label">Due</span>
          <input type="date" className="input" value={h.dueOn} onChange={(e) => head("dueOn", e.target.value)} />
        </label>
      </section>

      {contractCents > 0 && (
        <section className="card flex flex-wrap items-end gap-3 p-4 text-sm">
          <p className="mr-auto">
            Contract {formatCents(contractCents)}
            <span className="block text-gray-600">{leftToBillCents >= 0 ? `${formatCents(leftToBillCents)} not billed on other invoices` : `Other invoices are ${formatCents(-leftToBillCents)} over it`}</span>
          </p>
          <label>
            <span className="label">Percent of contract</span>
            <input inputMode="decimal" className="input w-28" value={percent} onChange={(e) => setPercent(e.target.value)} />
          </label>
          <button type="button" className="btn-secondary" onClick={addPercent}>
            Add
          </button>
          {leftToBillCents > 0 && (
            <button type="button" className="btn-secondary" onClick={() => add("Balance of the contract", leftToBillCents)}>
              Add the rest
            </button>
          )}
        </section>
      )}

      {schedule.length > 1 && (
        <section aria-label="Payment schedule" className="card p-4 text-sm">
          <h2 className="font-semibold">Payment schedule</h2>
          <p className="text-gray-600">From the approved proposal. Add the payment this invoice is for.</p>
          <ul className="mt-2 divide-y">
            {schedule.map((p) => {
              const here = lines.some((l) => l.description === p.line);
              return (
                <li key={p.line} className="flex flex-wrap items-center gap-3 py-2">
                  <span className="mr-auto">{p.label}</span>
                  <span className="tabular-nums">{formatCents(p.cents, { cents: true })}</span>
                  {p.on || here ? (
                    <span className="text-gray-600">On {p.on ?? "this invoice"}</span>
                  ) : (
                    <button type="button" className="btn-secondary px-2 py-1 text-xs" aria-label={`Add ${p.label}`} onClick={() => add(p.line, p.cents, { taxable: false })}>
                      Add
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <section className="card p-4">
        <h2 className="font-semibold">Lines</h2>
        <ul className="mt-2 space-y-3">
          {lines.map((l) => (
            <li key={l.key} className="grid grid-cols-[4.5rem_1fr_auto_2.5rem] items-start gap-2 sm:grid-cols-[1fr_4.5rem_7.5rem_7rem_2.5rem]">
              <textarea aria-label="Description" rows={1} placeholder="Description" className="input col-span-4 field-sizing-content sm:col-span-1" value={l.description} onChange={(e) => line(l.key, { description: e.target.value })} />
              <input aria-label="Quantity" inputMode="decimal" className="input text-right" value={l.qty} onChange={(e) => line(l.key, { qty: e.target.value })} />
              <input aria-label="Price" inputMode="decimal" placeholder="0.00" className="input text-right" value={l.price} onChange={(e) => line(l.key, { price: e.target.value })} />
              <span className="py-2 text-right text-sm tabular-nums">{formatCents(lineCents(l), { cents: true })}</span>
              <button
                type="button"
                className="icon-btn"
                aria-label={`Remove ${l.description || "line"}`}
                onClick={() => {
                  setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [blank()]));
                  setDirty(true);
                }}
              >
                ✕
              </button>
              <textarea
                aria-label="Details"
                rows={1}
                placeholder="Details for the customer (optional: scope, materials; - starts a bullet)"
                className="input col-span-4 field-sizing-content text-sm sm:col-span-4"
                value={l.details}
                onChange={(e) => line(l.key, { details: e.target.value })}
              />
              {h.rate.trim() && (
                <label className="col-span-4 flex items-center gap-2 text-sm text-gray-700 sm:col-span-5">
                  <input type="checkbox" checked={l.taxable} onChange={(e) => line(l.key, { taxable: e.target.checked })} />
                  Taxable
                </label>
              )}
            </li>
          ))}
        </ul>
        <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary" onClick={() => setLines((ls) => [...ls, blank()])}>
              Add line
            </button>
            {products.length > 0 && (
              <select
                aria-label="Add from products"
                className="input w-auto"
                value=""
                onChange={(e) => {
                  const p = products.find((x) => x.id === e.target.value);
                  if (p) add(p.name, p.unitCents, { details: p.description, taxable: p.taxable });
                }}
              >
                <option value="">Add from products…</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} ({formatCents(p.unitCents, { cents: true })})
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="grid grid-cols-[auto_8rem] items-center gap-x-4 gap-y-1.5 text-right text-sm">
            <span className="text-gray-600">Subtotal</span>
            <span className="tabular-nums">{formatCents(subtotal, { cents: true })}</span>
            <label htmlFor="inv-rate" className="text-gray-600">
              Tax rate (%)
            </label>
            <input id="inv-rate" inputMode="decimal" className="input py-1 text-right" placeholder="none" value={h.rate} onChange={(e) => head("rate", e.target.value)} />
            <label htmlFor="inv-tax" className="text-gray-600">
              Sales tax
            </label>
            {h.rate.trim() ? (
              <span id="inv-tax" data-testid="invoice-tax" className="tabular-nums">
                {formatCents(taxCents, { cents: true })}
              </span>
            ) : (
              <input id="inv-tax" inputMode="decimal" className="input py-1 text-right" placeholder="0.00" value={h.tax} onChange={(e) => head("tax", e.target.value)} />
            )}
            {inv.lateFeeCents > 0 && (
              <>
                <span className="text-gray-600">Late fees</span>
                <span className="tabular-nums">{formatCents(inv.lateFeeCents, { cents: true })}</span>
              </>
            )}
            {inv.discountCents > 0 && (
              <>
                <span className="text-gray-600">Discounts</span>
                <span className="tabular-nums">-{formatCents(inv.discountCents, { cents: true })}</span>
              </>
            )}
            <span className="font-semibold">Total</span>
            <span data-testid="invoice-total" className="font-semibold tabular-nums">
              {formatCents(total, { cents: true })}
            </span>
          </div>
        </div>
        <label className="mt-4 block">
          <span className="label">Note on the invoice</span>
          <textarea className="input" rows={2} maxLength={4000} value={h.notes} onChange={(e) => head("notes", e.target.value)} />
        </label>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 text-sm">
          <button type="button" className="btn-primary" disabled={pending || !dirty} onClick={save}>
            {pending ? "Saving…" : "Save invoice"}
          </button>
          <span role="status" className={error ? "text-red-700" : "text-gray-600"}>
            {error || (dirty ? (inv.sent ? "Unsaved. The customer's link changes when you save." : "Unsaved changes") : "Saved")}
          </span>
        </div>
      </div>
    </fieldset>
  );
}
