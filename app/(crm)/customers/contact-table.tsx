import Link from "next/link";
import { leadSourceOf } from "@/lib/customer-source";
import { formatAddress } from "@/lib/notifications/discord-embeds";
import { formatPhone } from "@/lib/phone";
import type { listCustomers } from "@/lib/services/customers";

type Row = Awaited<ReturnType<typeof listCustomers>>[number];

/** Bulldog's contact list: a filter box over one table, like the remodeling CRM the office used before. */
export function ContactTable({ rows, q, source, tag }: { rows: Row[]; q: string; source: string; tag: string }) {
  const sources = [...new Set(rows.map((r) => leadSourceOf(r.notes)).filter(Boolean))].sort();
  const shown = source ? rows.filter((r) => leadSourceOf(r.notes) === source) : rows;
  return (
    <>
      <form action="/customers" className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-gray-50/60 p-4">
        {tag && <input type="hidden" name="tag" value={tag} />}
        <input name="q" type="search" defaultValue={q} className="input max-w-56" aria-label="Search name, phone, email or address" placeholder="Search…" />
        <select name="source" defaultValue={source} aria-label="Source" className="input max-w-72">
          <option value="">Source</option>
          {sources.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <button className="btn-primary ml-auto px-6">Filter</button>
        {(q || source || tag) && (
          <Link href="/customers" className="btn-secondary">
            Clear
          </Link>
        )}
      </form>
      {shown.length === 0 ? (
        <p className="mt-4 rounded-lg border border-gray-200 p-6 text-sm text-gray-600">{q || source || tag ? "No contacts match." : "No contacts yet. Add one, or import a list."}</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-lg border border-gray-200">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-left text-[11px] font-semibold tracking-wide text-gray-600 uppercase">
              <tr>
                <th className="px-4 py-3">Customer</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Phone</th>
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Source</th>
                <th className="px-4 py-3">Address</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {shown.map((c) => (
                <tr key={c.id} className="align-top hover:bg-gray-50/70">
                  <td className="px-4 py-3">
                    <Link href={`/customers/${c.id}`} className="font-medium text-brand hover:underline">
                      {c.name}
                    </Link>
                    {(c.doNotService || c.tags.length > 0) && (
                      <div className="mt-1 flex flex-wrap gap-1">
                        {c.doNotService && <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-800 uppercase">Do not service</span>}
                        {c.tags.map((t) => (
                          <Link key={t} href={`/customers?tag=${encodeURIComponent(t)}`} className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 uppercase">
                            {t}
                          </Link>
                        ))}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 break-all">{c.email && <a href={`mailto:${c.email}`}>{c.email}</a>}</td>
                  <td className="px-4 py-3 whitespace-nowrap">{c.phone && <a href={`tel:${c.phone}`}>{formatPhone(c.phone)}</a>}</td>
                  <td className="px-4 py-3">{c.type === "commercial" ? "Business" : "Homeowner"}</td>
                  <td className="px-4 py-3">{leadSourceOf(c.notes)}</td>
                  <td className="px-4 py-3">
                    {formatAddress(c.properties[0] ?? null)}
                    {c._count.properties > 1 && <span className="text-gray-500"> and {c._count.properties - 1} more</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
