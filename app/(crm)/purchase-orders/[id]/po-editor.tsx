"use client";

import { useEffect, useState, useTransition } from "react";
import type { PoItemStatus, PoStatus } from "@/generated/prisma/enums";
import { ITEM_STATUSES, ITEM_STATUS_LABEL, PO_STATUSES, PO_STATUS_LABEL } from "@/lib/job-labels";
import { formatCents, lineTotalCents, parseDollars } from "@/lib/money";
import { deletePoAction, savePoAction } from "../../job-actions";

const UNITS = ["ea", "box", "sq ft", "lin ft", "sheet", "gal", "bag", "roll", "set", "lot"];
const PLACES = ["Kitchen", "Primary bath", "Hall bath", "Basement", "Living room", "Bedroom", "Laundry", "Exterior", "Garage", "Whole house"];
const METHODS = ["Company card", "Check", "ACH", "Cash", "Store account", "Zelle"];

export type PoData = {
  id: string;
  number: string;
  openedAt: string;
  vendor: string;
  status: PoStatus;
  orderedOn: string;
  expectedOn: string;
  receivedOn: string;
  taxCents: number;
  deliveryCents: number;
  paid: boolean;
  paidOn: string;
  paidMethod: string;
  vendorRef: string;
  notes: string;
  items: { id: string; description: string; location: string; qty: number; unit: string; unitCents: number; status: PoItemStatus }[];
};
type Line = { key: string; description: string; location: string; qty: string; unit: string; unitCost: string; status: PoItemStatus };

let nextKey = 0;
const blank = (): Line => ({ key: `new-${nextKey++}`, description: "", location: "", qty: "1", unit: "ea", unitCost: "", status: "needed" });
const show = (cents: number) => (cents ? (cents / 100).toFixed(2) : "");
/** Blank counts as zero; anything that isn't a number is null so it can be flagged instead of saved as $0. */
const money = (s: string) => (s.trim() ? parseDollars(s) : 0);
const quantity = (s: string) => (/^\d+(\.\d+)?$/.test(s.trim()) ? Number(s) : null);
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());

export function PoEditor({ po, vendors }: { po: PoData; vendors: string[] }) {
  const [h, setH] = useState({
    vendor: po.vendor,
    status: po.status,
    orderedOn: po.orderedOn,
    expectedOn: po.expectedOn,
    receivedOn: po.receivedOn,
    tax: show(po.taxCents),
    delivery: show(po.deliveryCents),
    paid: po.paid,
    paidOn: po.paidOn,
    paidMethod: po.paidMethod,
    vendorRef: po.vendorRef,
    notes: po.notes,
  });
  const [lines, setLines] = useState<Line[]>(() => {
    const saved = po.items.map((i) => ({ key: i.id, description: i.description, location: i.location, qty: String(i.qty), unit: i.unit, unitCost: show(i.unitCents), status: i.status }));
    return saved.length ? saved : [{ ...blank(), key: "first" }];
  });
  const [openedAt, setOpenedAt] = useState(po.openedAt);
  // Counts edits, so typing during a save still shows as unsaved afterwards.
  const [edits, setEdits] = useState(0);
  const [savedEdits, setSavedEdits] = useState(0);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const dirty = edits !== savedEdits;
  const touched = () => setEdits((n) => n + 1);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const head = <K extends keyof typeof h>(k: K, v: (typeof h)[K]) => {
    setH((o) => ({ ...o, [k]: v }));
    touched();
  };
  const line = (key: string, patch: Partial<Line>) => {
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    touched();
  };
  const lineCents = (l: Line) => lineTotalCents({ qty: quantity(l.qty) ?? 0, unitCents: money(l.unitCost) ?? 0 });
  const subtotal = lines.filter((l) => l.status !== "returned").reduce((s, l) => s + lineCents(l), 0);
  const total = h.status === "cancelled" ? 0 : subtotal + (money(h.tax) ?? 0) + (money(h.delivery) ?? 0);

  function markAll(status: PoItemStatus) {
    setLines((ls) => ls.map((l) => (l.description.trim() && l.status !== "returned" ? { ...l, status } : l)));
    if (h.status === "draft") setH((o) => ({ ...o, status: "ordered", orderedOn: o.orderedOn || today() }));
    touched();
  }

  function save() {
    const taxCents = money(h.tax);
    const deliveryCents = money(h.delivery);
    if (taxCents == null) return setError("Tax isn't a dollar amount");
    if (deliveryCents == null) return setError("Delivery isn't a dollar amount");
    const items: Omit<PoData["items"][number], "id">[] = [];
    for (const l of lines) {
      const unitCents = money(l.unitCost);
      const qty = quantity(l.qty);
      const name = l.description.trim() || "A line with no name";
      if (unitCents == null) return setError(`${name}: the unit cost isn't a dollar amount`);
      if (qty == null) return setError(`${name}: the quantity isn't a number`);
      items.push({ description: l.description, location: l.location, qty, unit: l.unit, unitCents, status: l.status });
    }
    setError("");
    const saving = edits;
    start(async () => {
      const { vendor, status, orderedOn, expectedOn, receivedOn, paid, paidOn, paidMethod, vendorRef, notes } = h;
      const r = await savePoAction(po.id, { vendor, status, orderedOn, expectedOn, receivedOn, taxCents, deliveryCents, paid, paidOn, paidMethod, vendorRef, notes, items }, openedAt);
      if ("error" in r) return setError(r.error);
      setOpenedAt(r.savedAt);
      setSavedEdits(saving);
      setH((o) => ({ ...o, status: r.status, receivedOn: r.receivedOn, paidOn: r.paidOn }));
    });
  }

  return (
    <div className="mt-4 space-y-4">
      <section className="card grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
        <label className="sm:col-span-2">
          <span className="label">Vendor</span>
          <input className="input" list="vendors" value={h.vendor} onChange={(e) => head("vendor", e.target.value)} />
          <Options id="vendors" values={vendors} />
        </label>
        <label>
          <span className="label">PO status</span>
          <select className="input" value={h.status} onChange={(e) => head("status", e.target.value as PoStatus)}>
            {PO_STATUSES.map((s) => (
              <option key={s} value={s}>
                {PO_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <span className="mt-1 block text-xs text-gray-500">Follows the lines below once it&apos;s ordered.</span>
        </label>
        <label>
          <span className="label">Vendor order or invoice #</span>
          <input className="input" value={h.vendorRef} onChange={(e) => head("vendorRef", e.target.value)} />
        </label>
        <label>
          <span className="label">Ordered on</span>
          <input type="date" className="input" value={h.orderedOn} onChange={(e) => head("orderedOn", e.target.value)} />
        </label>
        <label>
          <span className="label">Expected</span>
          <input type="date" className="input" value={h.expectedOn} onChange={(e) => head("expectedOn", e.target.value)} />
        </label>
        <label>
          <span className="label">Received on</span>
          <input type="date" className="input" value={h.receivedOn} onChange={(e) => head("receivedOn", e.target.value)} />
        </label>
      </section>

      <section className="card">
        <div className="flex flex-wrap items-center gap-2 border-b p-3">
          <h2 className="mr-auto font-semibold">Materials</h2>
          <span className="text-sm text-gray-600">Mark all:</span>
          {(["ordered", "received", "installed"] as const).map((s) => (
            <button key={s} type="button" className="btn-secondary px-3 py-1" onClick={() => markAll(s)}>
              {ITEM_STATUS_LABEL[s]}
            </button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="text-left text-xs text-gray-600">
              <tr>
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="w-40 px-1 py-2 font-medium">Where it goes</th>
                <th className="w-20 px-1 py-2 font-medium">Qty</th>
                <th className="w-24 px-1 py-2 font-medium">Unit</th>
                <th className="w-28 px-1 py-2 font-medium">Unit cost</th>
                <th className="w-28 px-1 py-2 text-right font-medium">Line total</th>
                <th className="w-36 px-1 py-2 font-medium">Status</th>
                <th className="w-10" />
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.key} className={l.status === "returned" ? "opacity-60" : ""}>
                  <td className="px-3 py-1">
                    <input aria-label="Item" className="input py-1.5" value={l.description} onChange={(e) => line(l.key, { description: e.target.value })} />
                  </td>
                  <td className="px-1 py-1">
                    <input aria-label="Where it goes" className="input py-1.5" list="places" value={l.location} onChange={(e) => line(l.key, { location: e.target.value })} />
                  </td>
                  <td className="px-1 py-1">
                    <input aria-label="Quantity" inputMode="decimal" className="input py-1.5 text-right" value={l.qty} onChange={(e) => line(l.key, { qty: e.target.value })} />
                  </td>
                  <td className="px-1 py-1">
                    <input aria-label="Unit" className="input py-1.5" list="units" value={l.unit} onChange={(e) => line(l.key, { unit: e.target.value })} />
                  </td>
                  <td className="px-1 py-1">
                    <input aria-label="Unit cost" inputMode="decimal" className="input py-1.5 text-right" placeholder="0.00" value={l.unitCost} onChange={(e) => line(l.key, { unitCost: e.target.value })} />
                  </td>
                  <td className="px-1 py-1 text-right tabular-nums">{formatCents(lineCents(l), { cents: true })}</td>
                  <td className="px-1 py-1">
                    <select aria-label="Item status" className="input py-1.5" value={l.status} onChange={(e) => line(l.key, { status: e.target.value as PoItemStatus })}>
                      {ITEM_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {ITEM_STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="pr-2">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Remove ${l.description || "line"}`}
                      onClick={() => {
                        setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : [blank()]));
                        touched();
                      }}
                    >
                      ✕
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Options id="units" values={UNITS} />
          <Options id="places" values={PLACES} />
        </div>
        <div className="flex flex-wrap items-start justify-between gap-4 p-3">
          <button type="button" className="btn-secondary" onClick={() => setLines((ls) => [...ls, blank()])}>
            Add line
          </button>
          <div className="grid grid-cols-[auto_8rem] items-center gap-x-4 gap-y-1.5 text-right text-sm">
            <span className="text-gray-600">Subtotal</span>
            <span className="tabular-nums">{formatCents(subtotal, { cents: true })}</span>
            <label htmlFor="po-tax" className="text-gray-600">
              Tax
            </label>
            <input id="po-tax" inputMode="decimal" className="input py-1 text-right" placeholder="0.00" value={h.tax} onChange={(e) => head("tax", e.target.value)} />
            <label htmlFor="po-delivery" className="text-gray-600">
              Delivery
            </label>
            <input id="po-delivery" inputMode="decimal" className="input py-1 text-right" placeholder="0.00" value={h.delivery} onChange={(e) => head("delivery", e.target.value)} />
            <span className="font-semibold">Total</span>
            <span data-testid="po-total" className="font-semibold tabular-nums">
              {formatCents(total, { cents: true })}
            </span>
          </div>
        </div>
      </section>

      <section className="card grid gap-4 p-4 sm:grid-cols-3">
        <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
          <input type="checkbox" className="size-4" checked={h.paid} onChange={(e) => head("paid", e.target.checked)} />
          Paid to the vendor
        </label>
        {h.paid && (
          <>
            <label>
              <span className="label">Paid on</span>
              <input type="date" className="input" value={h.paidOn} onChange={(e) => head("paidOn", e.target.value)} />
            </label>
            <label>
              <span className="label">Paid with</span>
              <input className="input" list="methods" value={h.paidMethod} onChange={(e) => head("paidMethod", e.target.value)} />
              <Options id="methods" values={METHODS} />
            </label>
          </>
        )}
        <label className="sm:col-span-3">
          <span className="label">Notes</span>
          <textarea className="input" rows={2} value={h.notes} onChange={(e) => head("notes", e.target.value)} />
        </label>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-3 text-sm">
          <button type="button" className="btn-primary" disabled={pending || !dirty} onClick={save}>
            {pending ? "Saving…" : "Save PO"}
          </button>
          <span role="status" className={error ? "text-red-700" : "text-gray-600"}>
            {error || (pending ? "" : dirty ? "Unsaved changes" : edits ? "Saved" : "")}
          </span>
          <button
            type="button"
            className="ml-auto text-gray-500 underline hover:text-red-700"
            disabled={pending}
            onClick={() => {
              if (!confirm(`Delete ${po.number}? This can't be undone.`)) return;
              setSavedEdits(edits);
              start(async () => setError((await deletePoAction(po.id))?.error ?? ""));
            }}
          >
            Delete PO
          </button>
        </div>
      </div>
    </div>
  );
}

function Options({ id, values }: { id: string; values: string[] }) {
  return (
    <datalist id={id}>
      {values.map((v) => (
        <option key={v} value={v} />
      ))}
    </datalist>
  );
}
