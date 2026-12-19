"use client";

// One change order as a card (DripJobs-style): coloured header with CO #, date and total; the items (folded);
// the summary; the customer's signature, or Approve while it waits. Used above the approved proposal and on /co.

import { useState } from "react";
import { IconCheckCircle, IconChevron, IconDownload, IconList, IconCalculator, IconPen } from "@/components/portal/icons";
import { Text } from "@/components/quotes/quote-document";
import { formatCents, formatRate, lineTotalCents } from "@/lib/money";
import type { ClientChangeOrder } from "@/lib/quote-math";

const usd = (c: number) => formatCents(c, { cents: true });
const dayOf = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${m}/${d}/${y}`;
};
const PILL = { draft: "bg-gray-400 text-white", sent: "bg-amber-400 text-amber-950", accepted: "bg-emerald-500 text-white", cancelled: "bg-gray-400 text-white" } as const;
const LABEL = { draft: "Draft", sent: "Pending", accepted: "Accepted", cancelled: "Cancelled" } as const;

function Head({ icon, children, color }: { icon: React.ReactNode; children: React.ReactNode; color: string }) {
  return (
    <h3 className="flex items-center gap-3 text-base font-semibold text-gray-900">
      <span className="flex size-8 items-center justify-center rounded-lg text-white" style={{ backgroundColor: color }}>
        {icon}
      </span>
      {children}
    </h3>
  );
}

export function ChangeOrderCard({ c, base, approve, showTitle }: { c: ClientChangeOrder; base: string; approve?: React.ReactNode; showTitle?: boolean }) {
  const [open, setOpen] = useState<string[]>([]);
  const color = c.company.color;
  const toggle = (id: string) => setOpen((o) => (o.includes(id) ? o.filter((x) => x !== id) : [...o, id]));
  return (
    <article aria-label={`Change order ${c.number}`} className="overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
      <header className="relative overflow-hidden px-5 py-4 text-white sm:px-6" style={{ backgroundColor: color }}>
        <span aria-hidden className="pointer-events-none absolute -top-16 -right-16 size-48 rounded-full bg-white/[0.06]" />
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <h2 className="text-2xl font-bold">Change Order</h2>
            {showTitle && c.title && <h3 className="text-sm font-normal text-white/80">{c.title}</h3>}
          </div>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide uppercase ${PILL[c.status]}`}>{LABEL[c.status]}</span>
        </div>
        <dl className="relative mt-3 grid grid-cols-3 gap-3 border-t border-white/20 pt-3 text-sm">
          <div>
            <dt className="text-[11px] tracking-wide text-white/70 uppercase">CO #</dt>
            <dd className="text-base font-semibold">{c.number}</dd>
          </div>
          <div>
            <dt className="text-[11px] tracking-wide text-white/70 uppercase">Date</dt>
            <dd className="text-base font-semibold">{dayOf(c.date)}</dd>
          </div>
          <div>
            <dt className="text-[11px] tracking-wide text-white/70 uppercase">Total</dt>
            <dd className="text-base font-semibold tabular-nums">{usd(c.totals.totalCents)}</dd>
          </div>
        </dl>
      </header>

      <section className="border-b border-gray-100 px-5 py-4 sm:px-6" aria-label="Items">
        <div className="mb-3 flex items-center justify-between">
          <Head icon={<IconList />} color={color}>
            Items
          </Head>
          <span className="text-xs text-gray-400">Tap to expand</span>
        </div>
        {c.note && (
          <div className="mb-3">
            <Text>{c.note}</Text>
          </div>
        )}
        <ul className="space-y-2">
          {c.items.map((i) => {
            const shown = open.includes(i.id);
            return (
              <li key={i.id} className="rounded-xl border border-gray-200">
                <button type="button" aria-expanded={shown} onClick={() => toggle(i.id)} className="flex w-full items-start justify-between gap-3 px-4 py-3 text-left">
                  <span className="min-w-0">
                    <span className="block font-semibold text-gray-900">{i.name}</span>
                    {i.qty !== 1 && (
                      <span className="block text-xs text-gray-500">
                        {i.qty} {i.unit || "×"} at {usd(i.unitCents)}
                      </span>
                    )}
                    {!shown && i.description && <span className="mt-0.5 line-clamp-1 block text-sm text-gray-500">{i.description.replace(/\s+/g, " ")}</span>}
                  </span>
                  <span className={`flex shrink-0 items-center gap-2 font-semibold whitespace-nowrap ${i.unitCents < 0 ? "text-emerald-700" : "text-gray-900"}`}>
                    {usd(lineTotalCents(i))}
                    <IconChevron className={`size-4 text-gray-400 transition ${shown ? "rotate-180" : ""}`} />
                  </span>
                </button>
                {shown && i.description && (
                  <div className="border-t border-gray-100 px-4 py-3">
                    <Text>{i.description}</Text>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      <section className="border-b border-gray-100 px-5 py-4 sm:px-6" aria-label="Summary">
        <Head icon={<IconCalculator />} color={color}>
          Summary
        </Head>
        <dl className="mt-2 divide-y divide-gray-100 text-sm">
          <div className="flex justify-between py-2.5">
            <dt className="text-gray-600">Subtotal</dt>
            <dd className="font-semibold tabular-nums">{usd(c.totals.subtotalCents)}</dd>
          </div>
          <div className="flex justify-between py-2.5">
            <dt className="text-gray-600">Tax{c.taxRateBps ? ` (${formatRate(c.taxRateBps)})` : ""}</dt>
            <dd className="font-semibold tabular-nums">{usd(c.totals.taxCents)}</dd>
          </div>
          <div className="flex justify-between py-3 text-base" data-testid="co-total">
            <dt className="font-bold text-gray-900">Total</dt>
            <dd className="font-bold tabular-nums" style={{ color }}>
              {usd(c.totals.totalCents)}
            </dd>
          </div>
          {c.status === "sent" && (
            <>
              <div className="flex justify-between py-2.5">
                <dt className="text-gray-600">Project total before</dt>
                <dd className="tabular-nums">{usd(c.contractBeforeCents)}</dd>
              </div>
              <div className="flex justify-between py-2.5">
                <dt className="text-gray-600">New project total if approved</dt>
                <dd className="font-semibold tabular-nums">{usd(c.contractBeforeCents + c.totals.totalCents)}</dd>
              </div>
            </>
          )}
        </dl>
      </section>

      {c.accepted ? (
        <section className="px-5 py-4 sm:px-6" aria-label="Customer signature">
          <Head icon={<IconPen />} color={color}>
            Customer Signature
          </Head>
          <div className="mt-3 flex items-end justify-between gap-3 rounded-xl border border-gray-200 px-4 py-3">
            {c.accepted.hasImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={`${base}/signature`} alt={`Signature of ${c.accepted.signerName}`} className="h-16 w-auto max-w-[60%] object-contain" />
            ) : (
              <p className="font-semibold text-gray-900">{c.accepted.signerName}</p>
            )}
            <p className="text-right text-xs text-gray-500">
              <span className="block tracking-wide uppercase">Signed on</span>
              <span className="text-sm text-gray-800">{new Date(c.accepted.at).toLocaleDateString("en-US", { timeZone: "America/New_York" })}</span>
            </p>
          </div>
          <a href={`${base}/pdf`} className="mt-3 flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <IconDownload /> Download Signed Change Order PDF
          </a>
        </section>
      ) : (
        c.status === "sent" &&
        approve && (
          <section className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 sm:px-6" aria-label="Approve">
            <p className="flex items-center gap-1.5 text-sm text-gray-600">
              <IconCheckCircle className="size-4 text-emerald-600" /> Review the change and approve it to add it to your project.
            </p>
            {approve}
          </section>
        )
      )}
    </article>
  );
}
