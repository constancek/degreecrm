"use client";

// Interactive pieces of the proposal builder: the line-item dialog (with the products list), the settings form,
// and the send / copy-link buttons.

import { useState, useTransition } from "react";
import { Modal } from "@/lib/client/modal";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { formatCents } from "@/lib/money";
import { ITEM_KINDS, MEASUREMENTS, type Measurements } from "@/lib/quote-math";

type Result = { error?: string; ok?: string } | undefined;
type FormAction = (prev: Result, fd: FormData) => Promise<Result>;
const toDollars = (c: number) => (c ? (c / 100).toFixed(2) : "");
const toPct = (bps: number) => String(bps / 100);

export type ItemValue = { name: string; description: string; qty: number; unit: string; unitCents: number; taxable: boolean; optional: boolean; textOnly: boolean; packageId: string | null; kind?: string; measurements?: Measurements };
export type CatalogOption = { id: string; name: string; description: string; unit: string; unitCents: number; taxable: boolean; kind?: string; category?: string; sku?: string };

function DialogShell({ title, onClose, action, submit = "Save", wide, children }: { title: string; onClose: () => void; action: FormAction; submit?: string; wide?: boolean; children: React.ReactNode }) {
  const { state, pending, onSubmit } = useKeepForm<{ error?: string; ok?: string }>(action, onClose);
  return (
    <Modal title={title} onClose={onClose} wide={wide}>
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
    </Modal>
  );
}

/** Add Item / Add Optional / edit a line. Picking a product fills the fields; everything can still be changed. */
export function ItemDialog({ button, className = "btn-secondary", title, action, catalog, packages, initial, label, simple }: { button: React.ReactNode; className?: string; title: string; action: FormAction; catalog: CatalogOption[]; packages: { id: string; name: string }[]; initial: ItemValue; label?: string; /** Change-order lines: no optional/text/save-to-catalog choices. */ simple?: boolean }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState(initial);
  const set = (patch: Partial<ItemValue>) => setV((x) => ({ ...x, ...patch }));
  const [price, setPrice] = useState(toDollars(initial.unitCents));
  return (
    <>
      <button
        type="button"
        className={className}
        aria-label={label}
        onClick={() => {
          setV(initial);
          setPrice(toDollars(initial.unitCents));
          setOpen(true);
        }}
      >
        {button}
      </button>
      {open && (
        <DialogShell title={title} onClose={() => setOpen(false)} action={action} wide>
          <div className={simple ? "hidden" : "flex flex-wrap gap-4 text-sm"}>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="textOnly" checked={v.textOnly} onChange={(e) => set({ textOnly: e.target.checked, optional: false })} />
              Description only (no price)
            </label>
            {!v.textOnly && (
              <label className="flex items-center gap-2">
                <input type="checkbox" name="optional" checked={v.optional} onChange={(e) => set({ optional: e.target.checked })} />
                Optional (the customer can add it)
              </label>
            )}
          </div>
          {catalog.length > 0 && (
            <label className="block">
              <span className="label">Product or service</span>
              <select
                className="input"
                defaultValue=""
                aria-label="Product or service"
                onChange={(e) => {
                  const c = catalog.find((x) => x.id === e.target.value);
                  if (!c) return;
                  set({ name: c.name, description: c.description, unit: c.unit, taxable: c.taxable, kind: c.kind ?? "service" });
                  setPrice(toDollars(c.unitCents));
                }}
              >
                <option value="">Select a product or service…</option>
                {catalog.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({formatCents(c.unitCents, { cents: true })})
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className={v.textOnly || simple ? "" : "grid gap-3 sm:grid-cols-[1fr_10rem]"}>
            <label className="block">
              <span className="label">Name</span>
              <input name="name" className="input" value={v.name} onChange={(e) => set({ name: e.target.value })} required maxLength={200} />
            </label>
            {!v.textOnly && !simple && (
              <label className="block">
                <span className="label">Item type</span>
                <select name="kind" className="input" value={v.kind ?? "service"} onChange={(e) => set({ kind: e.target.value })}>
                  {Object.entries(ITEM_KINDS).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </div>
          {!v.textOnly && (
            <div className="grid gap-3 sm:grid-cols-4">
              <label>
                <span className="label">Quantity</span>
                <input name="qty" className="input" inputMode="decimal" value={String(v.qty)} onChange={(e) => set({ qty: e.target.value as unknown as number })} />
              </label>
              <label>
                <span className="label">Unit</span>
                <input name="unit" className="input" value={v.unit} onChange={(e) => set({ unit: e.target.value })} maxLength={20} placeholder="ea" />
              </label>
              <label>
                <span className="label">Price ($)</span>
                <input name="price" className="input" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0.00" title="Put a minus in front for a credit or promo line, like -500" />
              </label>
              <label className="flex items-end gap-2 pb-2 text-sm">
                <input type="checkbox" name="taxable" checked={v.taxable} onChange={(e) => set({ taxable: e.target.checked })} />
                Taxable
              </label>
            </div>
          )}
          {!v.textOnly && !simple && (
            <details className="rounded-md border border-gray-200 p-3" open={Object.keys(v.measurements ?? {}).length > 0}>
              <summary className="cursor-pointer text-sm font-medium">Measurements</summary>
              <div className="mt-2 grid gap-3 sm:grid-cols-5">
                {(Object.entries(MEASUREMENTS) as [keyof typeof MEASUREMENTS, string][]).map(([k, l]) => (
                  <label key={k}>
                    <span className="label">{l}</span>
                    <input name={`m.${k}`} className="input" inputMode="decimal" defaultValue={v.measurements?.[k] ?? ""} />
                  </label>
                ))}
              </div>
            </details>
          )}
          {packages.length > 0 && (
            <label className="block">
              <span className="label">Package</span>
              <select name="packageId" className="input" value={v.packageId ?? ""} onChange={(e) => set({ packageId: e.target.value || null })}>
                <option value="">Every package (not in one package)</option>
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="block">
            <span className="label">Description</span>
            <textarea name="description" className="input" rows={8} value={v.description} onChange={(e) => set({ description: e.target.value })} maxLength={20_000} placeholder="Scope of work, what's included, warranty…" />
            <span className="mt-1 block text-xs text-gray-500">Line breaks show as typed. **Bold** and numbered lists (1. 2. 3.) work too.</span>
          </label>
          {!v.textOnly && !simple && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="saveToCatalog" />
              Save as a new product / service (to reuse it)
            </label>
          )}
        </DialogShell>
      )}
    </>
  );
}

/** Payments (deposit, tax, schedule) and what the customer sees. */
export function SettingsForm({ action, initial, disabled, people = [] }: { action: FormAction; initial: { depositBps: number; depositCents?: number | null; taxRateBps: number; milestones: { label: string; percentBps: number; cents?: number | null }[]; flags: Record<string, boolean>; countersignUserId?: string | null; videoUrl?: string }; disabled: boolean; people?: { id: string; name: string }[] }) {
  const { state, pending, onSubmit } = useKeepForm<{ error?: string; ok?: string }>(action);
  const [rows, setRows] = useState(initial.milestones.map((m, i) => ({ key: i, label: m.label, pct: m.cents != null ? toDollars(m.cents) : toPct(m.percentBps), mode: m.cents != null ? "usd" : "pct" })));
  const usdDeposit = initial.depositCents !== null && initial.depositCents !== undefined;
  const toggle = (name: string, title: string, help: string) => (
    <label className="flex items-start gap-3 py-1.5">
      <input type="checkbox" name={name} defaultChecked={initial.flags[name]} className="mt-1 size-4" disabled={disabled} />
      <span>
        <span className="block text-sm font-medium text-gray-900">{title}</span>
        <span className="block text-xs text-gray-500">{help}</span>
      </span>
    </label>
  );
  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <fieldset disabled={disabled} className="space-y-5">
        <section className="rounded-lg border border-gray-200 p-4">
          <h3 className="font-semibold">Payments</h3>
          <div className="mt-3 grid gap-3 sm:grid-cols-3">
            <div>
              <span className="label">Deposit</span>
              <div className="flex gap-2">
                <input name="deposit" className="input" inputMode="decimal" aria-label="Deposit" defaultValue={usdDeposit ? toDollars(initial.depositCents!) : toPct(initial.depositBps)} />
                <select name="depositMode" className="input w-20" aria-label="Deposit in" defaultValue={usdDeposit ? "usd" : "pct"}>
                  <option value="pct">%</option>
                  <option value="usd">$</option>
                </select>
              </div>
            </div>
            <label>
              <span className="label">Tax rate (%)</span>
              <input name="tax" className="input" inputMode="decimal" defaultValue={toPct(initial.taxRateBps)} />
            </label>
          </div>
          <p className="mt-2 text-xs text-gray-500">The customer pays the deposit by check, cash or another way you set in Settings → Invoices. Nothing is charged online.</p>
          <div className="mt-4">
            <div className="flex items-center gap-3">
              <span className="text-xs font-semibold text-gray-500">Schedule</span>
              <button type="button" className="btn-secondary px-2 py-1 text-xs" onClick={() => setRows((r) => [...r, { key: Date.now(), label: "", pct: "", mode: "pct" }])}>
                + Add payment
              </button>
            </div>
            <ul className="mt-2 space-y-2">
              <li className="text-sm text-gray-700">Deposit first, then:</li>
              {rows.map((r) => (
                <li key={r.key} className="flex flex-wrap items-center gap-2">
                  <input name="milestoneLabel" className="input max-w-xs" aria-label="Payment name" placeholder="e.g. Rough-in complete" defaultValue={r.label} maxLength={80} />
                  <input name="milestonePct" className="input w-28" aria-label="Payment amount" placeholder="0" inputMode="decimal" defaultValue={r.pct} />
                  <select name="milestoneMode" className="input w-20" aria-label="Payment in" defaultValue={r.mode}>
                    <option value="pct">%</option>
                    <option value="usd">$</option>
                  </select>
                  <button type="button" className="text-sm text-red-700 hover:underline" onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}>
                    Remove
                  </button>
                </li>
              ))}
              <li className="text-sm text-gray-700">and the remaining balance at completion.</li>
            </ul>
          </div>
          <div className="mt-3">
            {toggle("showSchedule", "Show schedule on proposal", "Lists each payment under Your Investment.")}
            {toggle("showSchedulePct", "Show schedule percentages", "Adds the percent next to each payment.")}
          </div>
        </section>
        <section className="rounded-lg border border-gray-200 p-4">
          <h3 className="font-semibold">Proposal display</h3>
          <div className="mt-2">
            {toggle("quantityOnly", "Line item quantity only", "Hides the price on each line; only the totals show.")}
            {toggle("hideTotal", "Hide project total", "Hides the total from the proposal page.")}
            {toggle("hideTopDeposit", "Hide top deposit", "Hides the deposit badge at the top of the page.")}
            {toggle("hideBottomDeposit", "Hide bottom deposit", "Hides the deposit in the bar at the bottom of the page.")}
          </div>
          <p className="mt-3 rounded-md bg-blue-50 p-2 text-xs text-blue-900">The options below show to the customer once the proposal is sent.</p>
          <div className="mt-2">
            {toggle("allowReject", "Allow the customer to decline", "They give a reason; the deal moves to Proposal Rejected.")}
            {toggle("allowChanges", "Allow change requests", "Their request shows in the activity log.")}
          </div>
        </section>
        <section className="rounded-lg border border-gray-200 p-4">
          <h3 className="font-semibold">Countersign</h3>
          <div className="mt-2">{toggle("countersign", "Countersign approved proposal", "After the customer signs, someone from the office signs too. Their name and date print on the PDF.")}</div>
          <label className="mt-2 block max-w-sm">
            <span className="label">Who countersigns</span>
            <select name="countersignUserId" className="input" defaultValue={initial.countersignUserId ?? ""}>
              <option value="">Anyone in the office</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </section>
        <section className="rounded-lg border border-gray-200 p-4">
          <h3 className="font-semibold">Video</h3>
          <label className="mt-2 block">
            <span className="label">Video link (YouTube, Vimeo or Loom): plays on the customer&apos;s proposal page</span>
            <input name="videoUrl" className="input" defaultValue={initial.videoUrl ?? ""} placeholder="https://" maxLength={500} />
          </label>
        </section>
      </fieldset>
      <ErrorText text={state?.error} />
      {state?.ok && (
        <p role="status" className="text-sm text-emerald-700">
          {state.ok}
        </p>
      )}
      {!disabled && (
        <button className="btn-primary" disabled={pending}>
          {pending ? "Saving…" : "Save settings"}
        </button>
      )}
    </form>
  );
}

/** Opens the link to the customer and copies it. Sends nothing. */
export function SendButtons({ send, text, status, canText, noun = "proposal" }: { send: () => Promise<{ error?: string; link?: string }>; text: () => Promise<Result>; status: string; canText: boolean; noun?: string }) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const copy = (l: string) =>
    navigator.clipboard?.writeText(l).then(
      () => setMsg(`Link copied: ${l}`),
      () => setMsg(`Link: ${l}`),
    ) ?? setMsg(`Link: ${l}`);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setErr("");
              const r = await send();
              if (r.error) setErr(r.error);
              else if (r.link) copy(r.link);
            })
          }
        >
          {status === "draft" ? "Send: open link and copy it" : "Copy link"}
        </button>
        {canText && (
          <button
            type="button"
            className="btn-secondary"
            disabled={pending}
            onClick={() =>
              confirm(`Text the ${noun} link to the customer now?`) &&
              start(async () => {
                setErr("");
                const r = await text();
                if (r?.error) setErr(r.error);
                else setMsg("Texted the link to the customer.");
              })
            }
          >
            Text link to customer
          </button>
        )}
      </div>
      {msg && (
        <p role="status" className="text-sm break-all text-emerald-700">
          {msg}
        </p>
      )}
      {err && (
        <p role="alert" className="text-sm text-red-700">
          {err}
        </p>
      )}
      {status === "draft" && !msg && <p className="text-xs text-gray-500">Sending opens the private link and copies it for you to paste in a text or email. Nothing goes out by itself.</p>}
    </div>
  );
}

/** The office records an approval (paper copy, phone, in person). */
export function StaffApprove({ action, packages, optional, customerName }: { action: FormAction; packages: { id: string; name: string }[]; optional: { id: string; name: string; cents: number }[]; customerName: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Approve without signature
      </button>
      {open && (
        <DialogShell title="Approve without signature" submit="Approve" onClose={() => setOpen(false)} action={action}>
          <p className="text-sm text-gray-600">For a customer who approved on paper, by phone or in person. The job moves to Scheduled, the deal is won and a draft deposit invoice is made.</p>
          {packages.length > 0 && (
            <label className="block">
              <span className="label">Package they chose</span>
              <select name="packageId" className="input" required defaultValue={packages[0]!.id}>
                {packages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {optional.length > 0 && (
            <fieldset>
              <legend className="label">Add-ons they chose</legend>
              {optional.map((o) => (
                <label key={o.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="optionIds" value={o.id} /> {o.name} ({formatCents(o.cents, { cents: true })})
                </label>
              ))}
            </fieldset>
          )}
          <label className="block">
            <span className="label">Approved by</span>
            <input name="signerName" className="input" defaultValue={customerName} required maxLength={200} />
          </label>
          <label className="block">
            <span className="label">Note (optional)</span>
            <input name="note" className="input" maxLength={300} placeholder="e.g. Signed paper copy at the walkthrough" />
          </label>
        </DialogShell>
      )}
    </>
  );
}


/** Add Multiple: tick several products / services and their quantities, add them in one go. */
export function AddMultipleDialog({ action, catalog, packages }: { action: FormAction; catalog: CatalogOption[]; packages: { id: string; name: string }[] }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const shown = catalog.filter((c) => `${c.name} ${c.category ?? ""} ${c.sku ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)} disabled={catalog.length === 0} title={catalog.length === 0 ? "Add products and services first" : undefined}>
        Add Multiple
      </button>
      {open && (
        <DialogShell title="Add multiple items" onClose={() => setOpen(false)} action={action} submit="Add selected" wide>
          <input className="input" placeholder="Search products and services" aria-label="Search products and services" value={q} onChange={(e) => setQ(e.target.value)} />
          <ul className="max-h-80 divide-y overflow-y-auto border">
            {catalog.map((c) => (
              <li key={c.id} className={`flex items-center gap-3 px-3 py-2 text-sm ${shown.includes(c) ? "" : "hidden"}`}>
                <input type="checkbox" name="pick" value={c.id} aria-label={`Add ${c.name}`} />
                <span className="flex-1">
                  {c.name} <span className="text-gray-500">({formatCents(c.unitCents, { cents: true })}{c.unit && c.unit !== "ea" ? ` / ${c.unit}` : ""})</span>
                </span>
                <input name={`qty.${c.id}`} className="input w-20" inputMode="decimal" defaultValue="1" aria-label={`Quantity of ${c.name}`} />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-end gap-4">
            {packages.length > 0 && (
              <label>
                <span className="label">Package</span>
                <select name="packageId" className="input" defaultValue="">
                  <option value="">Every package</option>
                  {packages.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="flex items-center gap-2 pb-2 text-sm">
              <input type="checkbox" name="optional" />
              Optional (the customer can add them)
            </label>
          </div>
        </DialogShell>
      )}
    </>
  );
}
