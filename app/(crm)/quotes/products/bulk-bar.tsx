"use client";

import { useState } from "react";
import { ErrorText, useKeepForm } from "@/lib/client/use-keep-form";
import { bulkCatalogAction } from "../../quote-actions";

export const BULK_FORM = "bulk-products";

/** Changes or exports the ticked rows. The checkboxes sit in the table and join this form by its id. */
export function BulkBar({ companyId }: { companyId: string }) {
  const { state, pending, onSubmit } = useKeepForm(bulkCatalogAction.bind(null, companyId));
  const [cat, setCat] = useState(false);
  const [none, setNone] = useState(false);
  return (
    <form id={BULK_FORM} onSubmit={onSubmit} aria-label="Bulk changes" className="space-y-2">
      <details>
        <summary className="btn-secondary inline-block cursor-pointer list-none">Bulk actions</summary>
        <div className="mt-2 flex flex-wrap items-end gap-3 border bg-gray-50 p-3 text-sm [&_.input]:w-auto">
          <Pick name="setKind" label="Type" options={[["product", "Product"], ["service", "Service"]]} />
          <Pick name="setTaxable" label="Taxable" options={[["yes", "Yes"], ["no", "No"]]} />
          <Pick name="setStatus" label="Status" options={[["active", "Active"], ["inactive", "Inactive"]]} />
          <label className="flex min-h-9 items-center gap-2">
            <input type="checkbox" name="changeCategory" checked={cat} onChange={(e) => setCat(e.target.checked)} /> Change category
          </label>
          {cat && (
            <label>
              <span className="label">New category (blank = none)</span>
              <input name="setCategory" className="input" list="product-categories" maxLength={60} />
            </label>
          )}
          <button className="btn-primary" disabled={pending}>
            {pending ? "Saving…" : "Change ticked"}
          </button>
          <button
            type="button"
            className="btn-secondary"
            onClick={(e) => {
              const ids = new FormData(e.currentTarget.form!).getAll("id").map(String);
              setNone(!ids.length);
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- a file download, not a page
              if (ids.length) location.assign(`/quotes/products/export?${new URLSearchParams(ids.map((id) => ["id", id]))}`);
            }}
          >
            Export ticked
          </button>
        </div>
      </details>
      <ErrorText text={none ? "Tick at least one product or service" : state?.error} />
      {state?.ok && !none && (
        <p role="status" className="text-sm text-emerald-700">
          {state.ok}
        </p>
      )}
    </form>
  );
}

function Pick({ name, label, options }: { name: string; label: string; options: [string, string][] }) {
  return (
    <label>
      <span className="label">{label}</span>
      <select name={name} className="input" defaultValue="">
        <option value="">Don&apos;t change</option>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </select>
    </label>
  );
}
