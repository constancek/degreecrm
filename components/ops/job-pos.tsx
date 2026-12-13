import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { formatYmd } from "@/lib/format";
import { ITEM_STATUS_LABEL, ITEM_STATUS_TONE, PO_STATUS_LABEL, PO_STATUS_TONE } from "@/lib/job-labels";
import { formatCents } from "@/lib/money";
import type { PoRow, summarizePos } from "@/lib/services/purchase-orders";

/** The purchase orders on one job (both kinds of job). */
export function JobPoList({ pos, action }: { pos: PoRow[]; action?: React.ReactNode }) {
  return (
    <section className="card p-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="font-semibold">Purchase orders</h2>
        {action}
      </div>
      {pos.length === 0 ? (
        <p className="mt-2 text-sm text-gray-500">None yet. Start one to list the materials this job needs.</p>
      ) : (
        <ul className="mt-2 divide-y text-sm">
          {pos.map((p) => (
            <li key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
              <Link href={`/purchase-orders/${p.id}`} className="font-medium text-brand hover:underline">
                {p.number}
              </Link>
              <span className="text-gray-700">{p.vendor || "No vendor yet"}</span>
              <Badge label={PO_STATUS_LABEL[p.status]} tone={PO_STATUS_TONE[p.status]} />
              {p.expectedOn && p.openItems > 0 && <span className={p.late ? "font-medium text-red-700" : "text-gray-500"}>{p.late ? "Late, due" : "Due"} {formatYmd(p.expectedOn)}</span>}
              <span className="ml-auto tabular-nums">{formatCents(p.totalCents, { cents: true })}</span>
              <span className={`w-14 text-right ${p.paid ? "text-green-800" : "text-gray-500"}`}>{p.paid ? "Paid" : "Unpaid"}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function MissingMaterials({ items }: { items: ReturnType<typeof summarizePos>["openItems"] }) {
  return (
    <section className="card p-4">
      <h2 className="font-semibold">Materials not here yet</h2>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-gray-500">Nothing outstanding on this job&apos;s purchase orders.</p>
      ) : (
        <ul className="mt-2 divide-y text-sm">
          {items.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <div>
                  {i.qty} {i.unit} · {i.description}
                </div>
                <div className="text-xs text-gray-500">
                  {i.location && `${i.location} · `}
                  <Link href={`/purchase-orders/${i.poId}`} className="underline">
                    {i.poNumber}
                  </Link>
                  {i.vendor && ` · ${i.vendor}`}
                </div>
              </div>
              <Badge label={ITEM_STATUS_LABEL[i.status]} tone={ITEM_STATUS_TONE[i.status]} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
