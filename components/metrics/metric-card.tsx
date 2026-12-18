"use client";

import Link from "next/link";
import { useState } from "react";
import { formatCents } from "@/lib/money";
import type { MetricCard as Card } from "@/lib/services/metrics";

const SHOWN = 8;
const short = (cents: number) => (Math.abs(cents) >= 1_000_000 ? `$${(cents / 100_000).toFixed(Math.abs(cents) >= 10_000_000 ? 0 : 1)}k` : formatCents(cents, { cents: false }));

/** One card of the Metrics page: a table with bars, or the same figures as columns. One colour: the bars show size only. */
export function MetricCard({ card: c }: { card: Card }) {
  const [view, setView] = useState<"table" | "chart">("table");
  const [all, setAll] = useState(false);
  const money = c.kind === "money";
  const text = (v: number) => (money ? formatCents(v) : String(v));
  const max = Math.max(1, ...c.rows.map((r) => r.value));
  // Amounts: against the biggest row. Rates: the part of its own tries that worked out.
  const width = (r: (typeof c.rows)[number]) => (c.kind === "rate" ? (r.share ?? 0) : Math.max(0, (r.value / max) * 100));
  const rows = all ? c.rows : c.rows.slice(0, SHOWN);
  const rateText = (r: (typeof c.rows)[number]) => (c.kind === "rate" ? `${r.value} of ${r.of}, ${r.share}%` : `${text(r.value)}${r.share == null ? "" : `, ${r.share}%`}`);
  return (
    <section aria-label={c.title} className="card flex break-inside-avoid flex-col p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            <Link href={c.href} className="hover:underline">
              {c.title}
            </Link>
          </h2>
          <p className="text-sm text-gray-600">{c.about}</p>
        </div>
        <div role="group" aria-label={`Show ${c.title} as`} className="flex shrink-0 border border-gray-300 text-sm print:hidden">
          {(["table", "chart"] as const).map((v) => (
            <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`min-h-9 px-3 ${view === v ? "rounded-md bg-brand text-white" : "hover:bg-gray-100"}`}>
              {v === "table" ? "Table" : "Chart"}
            </button>
          ))}
        </div>
      </div>
      {c.rows.length === 0 ? (
        <p className="mt-4 text-sm text-gray-600">Nothing in this period.</p>
      ) : view === "table" ? (
        <div className="relative mt-3 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-300 text-left text-xs text-gray-600">
              <tr>
                <th className="py-2 pr-3 font-medium">{c.first}</th>
                <th className="w-2/5 py-2 pr-3 font-medium">
                  <span className="sr-only">Size</span>
                </th>
                <th className="py-2 pr-3 text-right font-medium">{c.valueLabel}</th>
                <th className="py-2 text-right font-medium whitespace-nowrap">{c.shareLabel}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.label} className="border-b border-gray-100">
                  <td className="max-w-40 py-2 pr-3 break-words">
                    {r.href ? (
                      <Link href={r.href} className="underline decoration-gray-300 underline-offset-2 hover:decoration-gray-900">
                        {r.label}
                      </Link>
                    ) : (
                      r.label
                    )}
                  </td>
                  <td className="py-2 pr-3" aria-hidden>
                    <div className={`h-3 ${c.kind === "rate" ? "bg-gray-200" : ""}`}>
                      <div className="h-3 bg-brand" style={{ width: `${width(r)}%`, minWidth: r.value > 0 ? 2 : 0 }} />
                    </div>
                  </td>
                  <td className="py-2 pr-3 text-right whitespace-nowrap tabular-nums">{c.kind === "rate" ? `${r.value} of ${r.of}` : text(r.value)}</td>
                  <td className="py-2 text-right tabular-nums">{r.share == null ? "" : `${r.share}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <ul aria-label={`${c.title} chart`} className="mt-4 flex h-56 gap-2">
          {c.rows.slice(0, SHOWN).map((r) => {
            const inside = (
              <>
                <span className="text-center text-xs tabular-nums">{c.kind === "rate" ? `${r.share}%` : money ? short(r.value) : r.value}</span>
                <span className="relative flex min-h-0 w-full flex-1 items-end justify-center border-b border-gray-400">
                  <span className="block w-full max-w-12 bg-brand group-hover:bg-brand-dark" style={{ height: `${width(r)}%`, minHeight: r.value > 0 ? 2 : 0 }} />
                </span>
                <span className="mt-1 line-clamp-2 h-8 w-full text-center text-xs break-words text-gray-600">{r.label}</span>
                <span role="tooltip" className="pointer-events-none absolute bottom-10 left-1/2 z-10 hidden w-max max-w-48 -translate-x-1/2 bg-gray-900 px-2 py-1 text-xs text-white group-hover:block group-focus-visible:block">
                  {r.label}: {rateText(r)}
                </span>
              </>
            );
            return (
              <li key={r.label} className="min-w-0 flex-1">
                {r.href ? (
                  <Link href={r.href} aria-label={`${r.label}: ${rateText(r)}`} className="group relative flex h-full flex-col">
                    {inside}
                  </Link>
                ) : (
                  <span className="group relative flex h-full flex-col">{inside}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {c.rows.length > SHOWN && (
        <button type="button" className="mt-2 self-start text-sm text-brand underline print:hidden" onClick={() => (view === "chart" ? (setView("table"), setAll(true)) : setAll(!all))}>
          {all && view === "table" ? "Show fewer" : `Show all ${c.rows.length}`}
        </button>
      )}
      <p className="mt-auto flex justify-between gap-3 pt-3 text-sm font-semibold">
        <span>{c.totalLabel}</span>
        <span className="tabular-nums">{text(c.total)}</span>
      </p>
    </section>
  );
}
