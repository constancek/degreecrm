"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Modal } from "@/lib/client/modal";
import { deleteViewAction, saveViewAction } from "@/app/(crm)/sales-list-actions";

/**
 * Sales List / Jobs List -> Manage columns: pick a view, show/hide and reorder columns, apply them (kept in the address as `cols`),
 * or save them as a named view of your own.
 */
export function ColumnsManager({ list, all, companyId, base, columns, views, view, back }: { list: "sales" | "jobs"; all: readonly (readonly [string, string])[]; companyId: string; base: string; columns: string[]; views: { id: string; name: string; builtin: boolean }[]; view: string; back: string }) {
  const router = useRouter();
  const label = Object.fromEntries(all) as Record<string, string>;
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState<string[]>(() => [...columns, ...all.map(([k]) => k).filter((k) => !columns.includes(k))]);
  const [shown, setShown] = useState(() => new Set(columns));
  const picked = order.filter((c) => shown.has(c));
  const go = (q: Record<string, string>) => {
    const u = new URLSearchParams(base);
    u.delete("cols");
    u.delete("view");
    for (const [k, v] of Object.entries(q)) if (v) u.set(k, v);
    setOpen(false);
    router.push(`${list === "jobs" ? "/jobs" : "/sales/list"}?${u}`);
  };
  const move = (i: number, by: number) => {
    const next = [...order];
    const [c] = next.splice(i, 1);
    next.splice(i + by, 0, c!);
    setOrder(next);
  };
  const saved = views.find((v) => v.id === view && !v.builtin);
  return (
    <>
      <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>
        Manage columns
      </button>
      {open && (
        <Modal title="Manage columns" onClose={() => setOpen(false)}>
          <p className="mt-1 text-sm text-gray-600">Show, hide and reorder the {list === "jobs" ? "Jobs List" : "Sales List"} columns.</p>
          <label className="mt-3 block">
            <span className="label">View</span>
            <select className="input" value={view} onChange={(e) => go({ view: e.target.value })}>
              {views.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </label>
          <ul aria-label="Columns" className="mt-3 divide-y border">
            {order.map((c, i) => (
              <li key={c} className="flex items-center gap-2 px-3 py-1.5 text-sm">
                <label className="flex flex-1 items-center gap-2">
                  <input
                    type="checkbox"
                    checked={shown.has(c)}
                    onChange={(e) => {
                      const next = new Set(shown);
                      if (e.target.checked) next.add(c);
                      else next.delete(c);
                      setShown(next);
                    }}
                  />
                  {label[c]}
                </label>
                <button type="button" aria-label={`Move ${label[c]} up`} disabled={i === 0} onClick={() => move(i, -1)} className="px-2 disabled:opacity-30">
                  ↑
                </button>
                <button type="button" aria-label={`Move ${label[c]} down`} disabled={i === order.length - 1} onClick={() => move(i, 1)} className="px-2 disabled:opacity-30">
                  ↓
                </button>
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <button type="button" className="btn-secondary" onClick={() => go({})}>
              Reset to default
            </button>
            <button type="button" className="btn-primary" disabled={!picked.length} onClick={() => go({ cols: picked.join(",") })}>
              Apply
            </button>
          </div>
          <form action={saveViewAction.bind(null, companyId, list === "jobs" ? "job_columns" : "sales_columns")} aria-label="Save as view" className="mt-4 flex flex-wrap items-end gap-2 border-t pt-3">
            <input type="hidden" name="columns" value={picked.join(",")} />
            <input type="hidden" name="back" value={back} />
            <label className="flex-1">
              <span className="label">View name</span>
              <input name="name" required maxLength={60} className="input" placeholder="e.g. My follow-ups" defaultValue={saved?.name ?? ""} />
            </label>
            <button className="btn-secondary" disabled={!picked.length}>
              Save view
            </button>
          </form>
          {saved && (
            <form action={deleteViewAction.bind(null, saved.id)} className="mt-2">
              <input type="hidden" name="back" value={back} />
              <button className="text-sm text-red-700 underline">Delete the view “{saved.name}”</button>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
