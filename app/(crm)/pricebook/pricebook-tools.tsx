"use client";

import { useState, useTransition } from "react";
import { TRADES } from "@/lib/stages";
import { formatCents } from "@/lib/money";
import { adjustPricesAction, applyImportAction, previewImportAction } from "./actions";

type ImportPreview = {
  add: { row: number; name: string }[];
  update: { row: number; name: string; changes: string[] }[];
  same: number;
  errors: { row: number; message: string }[];
};
type AdjustPreview = { count: number; examples: { id: string; name: string; from: number; to: number }[] };

/** Owner-only: spreadsheet download/upload and across-the-board price changes. Every change is previewed first. */
export function PriceBookTools() {
  const [open, setOpen] = useState<"import" | "adjust" | null>(null);
  return (
    <section className="card mt-4 p-4" aria-label="Price book tools">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Spreadsheet and bulk changes</h2>
        <a href="/pricebook/export" className="btn-secondary ml-auto" download>
          Download CSV
        </a>
        <button type="button" className="btn-secondary" aria-expanded={open === "import"} onClick={() => setOpen(open === "import" ? null : "import")}>
          Import CSV
        </button>
        <button type="button" className="btn-secondary" aria-expanded={open === "adjust"} onClick={() => setOpen(open === "adjust" ? null : "adjust")}>
          Change prices
        </button>
      </div>
      {open === "import" && <ImportPanel />}
      {open === "adjust" && <AdjustPanel />}
    </section>
  );
}

function ImportPanel() {
  const [text, setText] = useState("");
  const [fileName, setFileName] = useState("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  async function pick(file: File | undefined) {
    setPreview(null);
    setDone(null);
    setError(null);
    if (!file) return;
    if (file.size > 1_000_000) return setError("That file is over 1 MB.");
    const t = await file.text();
    setText(t);
    setFileName(file.name);
    start(async () => {
      const r = await previewImportAction(t);
      if (r.ok) setPreview(r.data);
      else setError(r.error);
    });
  }

  function apply() {
    start(async () => {
      const r = await applyImportAction(text);
      if (!r.ok) return setError(r.error);
      setPreview(null);
      setDone(`Added ${r.data.added}, updated ${r.data.updated}${r.data.skipped ? `, skipped ${r.data.skipped} with problems` : ""}.`);
    });
  }

  const changes = preview ? preview.add.length + preview.update.length : 0;
  return (
    <div className="mt-4 border-t pt-4">
      <p className="text-sm text-gray-600">
        Use the columns from Download CSV (Name and Price are required). Rows match by SKU, otherwise by name and trade. Nothing changes until you
        press Apply.
      </p>
      <label className="label mt-3" htmlFor="pb-import-file">
        CSV file
      </label>
      <input id="pb-import-file" type="file" accept=".csv,text/csv" className="input" onChange={(e) => pick(e.target.files?.[0])} />
      {pending && !preview && <p className="mt-2 text-sm text-gray-600">Reading {fileName}…</p>}
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="mt-2 text-sm text-emerald-700">
          {done}
        </p>
      )}
      {preview && (
        <div className="mt-3 text-sm" aria-label="Import preview">
          <p>
            {preview.add.length} new, {preview.update.length} changed, {preview.same} unchanged
            {preview.errors.length ? `, ${preview.errors.length} with problems (skipped)` : ""}.
          </p>
          {preview.errors.length > 0 && (
            <ul className="mt-2 list-disc pl-5 text-red-700">
              {preview.errors.slice(0, 20).map((e) => (
                <li key={e.row}>
                  Row {e.row}: {e.message}
                </li>
              ))}
            </ul>
          )}
          {(preview.add.length > 0 || preview.update.length > 0) && (
            <ul className="mt-2 max-h-64 overflow-auto border p-2">
              {preview.add.map((r) => (
                <li key={r.row}>
                  <span className="font-medium">New:</span> {r.name}
                </li>
              ))}
              {preview.update.map((r) => (
                <li key={r.row}>
                  <span className="font-medium">{r.name}:</span> {r.changes.join(", ")}
                </li>
              ))}
            </ul>
          )}
          <button type="button" className="btn-primary mt-3" disabled={pending || changes === 0} onClick={apply}>
            {changes === 0 ? "Nothing to change" : `Apply ${changes} change${changes === 1 ? "" : "s"}`}
          </button>
        </div>
      )}
    </div>
  );
}

function AdjustPanel() {
  const [percent, setPercent] = useState("");
  const [trade, setTrade] = useState("all");
  const [category, setCategory] = useState("all");
  const [round, setRound] = useState<"cent" | "dollar">("cent");
  const [preview, setPreview] = useState<AdjustPreview | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const opts = () => ({ percent: Number(percent), trade: trade as never, category: category as never, round });
  const reset = () => {
    setPreview(null);
    setDone(null);
    setError(null);
  };

  function check() {
    reset();
    start(async () => {
      const r = await adjustPricesAction(opts(), false);
      if (r.ok) setPreview(r.data);
      else setError(r.error);
    });
  }
  function apply() {
    start(async () => {
      const r = await adjustPricesAction(opts(), true);
      if (!r.ok) return setError(r.error);
      setPreview(null);
      setDone(`Changed ${r.data.count} price${r.data.count === 1 ? "" : "s"}.`);
    });
  }

  return (
    <div className="mt-4 border-t pt-4">
      <p className="text-sm text-gray-600">Raise or lower the price of active items by a percent. Proposals already sent keep their prices.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <div>
          <label className="label" htmlFor="pb-pct">
            Percent
          </label>
          <input id="pb-pct" className="input w-28" inputMode="decimal" placeholder="e.g. 5 or -3" value={percent} onChange={(e) => (reset(), setPercent(e.target.value))} />
        </div>
        <div>
          <label className="label" htmlFor="pb-trade">
            Trade
          </label>
          <select id="pb-trade" className="input w-auto" value={trade} onChange={(e) => (reset(), setTrade(e.target.value))}>
            <option value="all">Every trade</option>
            {TRADES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pb-cat">
            Category
          </label>
          <select id="pb-cat" className="input w-auto" value={category} onChange={(e) => (reset(), setCategory(e.target.value))}>
            <option value="all">Every category</option>
            <option value="equipment">Equipment</option>
            <option value="material">Material</option>
            <option value="labor">Labor</option>
            <option value="fee">Fee</option>
          </select>
        </div>
        <div>
          <label className="label" htmlFor="pb-round">
            Round to
          </label>
          <select id="pb-round" className="input w-auto" value={round} onChange={(e) => (reset(), setRound(e.target.value as "cent" | "dollar"))}>
            <option value="cent">Nearest cent</option>
            <option value="dollar">Whole dollars</option>
          </select>
        </div>
        <button type="button" className="btn-secondary" disabled={pending || !percent.trim()} onClick={check}>
          Preview
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-red-700">
          {error}
        </p>
      )}
      {done && (
        <p role="status" className="mt-2 text-sm text-emerald-700">
          {done}
        </p>
      )}
      {preview && (
        <div className="mt-3 text-sm" aria-label="Price change preview">
          <p>
            {preview.count} item{preview.count === 1 ? "" : "s"} would change{preview.count > preview.examples.length ? ", for example:" : ":"}
          </p>
          <ul className="mt-1 list-disc pl-5">
            {preview.examples.map((x) => (
              <li key={x.id}>
                {x.name}: <span className="code">{formatCents(x.from)}</span> to <span className="code">{formatCents(x.to)}</span>
              </li>
            ))}
          </ul>
          <button type="button" className="btn-primary mt-3" disabled={pending || preview.count === 0} onClick={apply}>
            {preview.count === 0 ? "Nothing to change" : `Change ${preview.count} price${preview.count === 1 ? "" : "s"}`}
          </button>
        </div>
      )}
    </div>
  );
}
