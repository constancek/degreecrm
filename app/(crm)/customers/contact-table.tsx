import { CONTACT_STATUSES } from "@/lib/auto-messages";
import Link from "next/link";
import { SelectAll } from "@/components/ui/select-all";
import { contactKindOptions, contactKindLabel, contactKindOf, customerSource } from "@/lib/customer-source";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { formatAddress } from "@/lib/notifications/discord-embeds";
import { formatPhone } from "@/lib/phone";
import type { listCustomers } from "@/lib/services/customers";
import { easternYmd } from "@/lib/services/dispatch";
import { bulkArchiveCustomersAction } from "../business-actions";

type Row = Awaited<ReturnType<typeof listCustomers>>[number];
export type ContactFilters = { q: string; tag: string; kind: string; source: string; owner: string; archived: boolean; business: boolean; status: string };

/** Bulldog's contact list (DripJobs layout): filters over one table, bulk export / archive of the ticked rows. */
export function ContactTable({ rows, f, sources, owners, balances, canExport, kinds }: { kinds: string[]; rows: Row[]; f: ContactFilters; sources: string[]; owners: { id: string; name: string }[]; balances: Map<string, number>; canExport: boolean }) {
  const filtered = Boolean(f.q || f.tag || f.kind || f.source || f.owner || f.archived || f.business || f.status);
  return (
    <>
      <form key={JSON.stringify(f)} action="/customers" aria-label="Filter contacts" className="mt-5 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-gray-50/60 p-4">
        {f.tag && <input type="hidden" name="tag" value={f.tag} />}
        <input name="q" type="search" defaultValue={f.q} className="input max-w-56" aria-label="Search name, phone, email or address" placeholder="Search…" />
        <select name="kind" defaultValue={f.kind} aria-label="Type" className="input max-w-40">
          <option value="">Type</option>
          {contactKindOptions(kinds, f.kind).map((k) => (
                <option key={k.value} value={k.value}>
                  {k.label}
                </option>
              ))}
        </select>
        <select name="source" defaultValue={f.source} aria-label="Source" className="input max-w-64">
          <option value="">Source</option>
          {sources.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <select name="owner" defaultValue={f.owner} aria-label="Salesperson" className="input max-w-48">
          <option value="">Salesperson</option>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <select name="status" defaultValue={f.status} aria-label="Status" className="input max-w-52">
          <option value="">Status</option>
          {CONTACT_STATUSES.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="archived" value="1" defaultChecked={f.archived} /> Show archived
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="business" value="1" defaultChecked={f.business} /> Show Business
        </label>
        <button className="btn-primary ml-auto px-6">Filter</button>
        {filtered && (
          <Link href="/customers" className="btn-secondary">
            Clear
          </Link>
        )}
      </form>
      {rows.length === 0 ? (
        <p className="mt-4 rounded-lg border border-gray-200 p-6 text-sm text-gray-600">{filtered ? "No contacts match." : "No contacts yet. Add one, or import a list."}</p>
      ) : (
        <form action={bulkArchiveCustomersAction} aria-label="Contacts" className="mt-4">
          <input type="hidden" name="back" value={new URLSearchParams(Object.entries({ q: f.q, tag: f.tag, kind: f.kind, source: f.source, owner: f.owner, archived: f.archived ? "1" : "", business: f.business ? "1" : "", status: f.status }).filter(([, v]) => v)).toString()} />
          <details className="relative mb-2 inline-block">
            <summary className="btn-secondary cursor-pointer list-none">Bulk actions</summary>
            <div className="absolute z-10 mt-1 grid min-w-48 gap-1 border bg-white p-2 shadow">
              {canExport && (
                <button formAction="/customers/export" formMethod="get" className="btn-secondary text-left">
                  Export selected
                </button>
              )}
              <button className="btn-secondary text-left">Archive selected</button>
            </div>
          </details>
          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-[11px] font-semibold text-gray-600">
                <tr>
                  <th className="w-8 px-3 py-3">
                    <SelectAll label="Select all contacts" />
                  </th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Source</th>
                  <th className="px-4 py-3">Address</th>
                  <th className="px-4 py-3">Salesperson</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Created</th>
                  {f.business && <th className="px-4 py-3">Business</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {rows.map((c) => (
                  <tr key={c.id} className="align-top hover:bg-gray-50/70">
                    <td className="px-3 py-3">
                      <input type="checkbox" name="id" value={c.id} aria-label={`Select ${c.name}`} />
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/customers/${c.id}`} className="font-medium text-brand hover:underline">
                        {c.name}
                      </Link>
                      {c.business && (
                        <Link href={`/businesses/${c.business.id}`} className="block text-xs text-gray-600 hover:underline">
                          {c.business.dba || c.business.legalName}
                        </Link>
                      )}
                      {(c.doNotService || c.archivedAt || c.tags.length > 0) && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {c.archivedAt && <span className="rounded bg-gray-200 px-1.5 py-0.5 text-[11px] font-medium text-gray-700">Archived</span>}
                          {c.doNotService && <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[11px] font-medium text-rose-800">Do not service</span>}
                          {c.tags.map((t) => (
                            <Link key={t} href={`/customers?tag=${encodeURIComponent(t)}`} className="rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800">
                              {t}
                            </Link>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 break-all">{c.email && <a href={`mailto:${c.email}`}>{c.email}</a>}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{c.phone && <a href={`tel:${c.phone}`}>{formatPhone(c.phone)}</a>}</td>
                    <td className="px-4 py-3">{contactKindLabel(contactKindOf(c))}</td>
                    <td className="px-4 py-3">{customerSource(c)}</td>
                    <td className="px-4 py-3">
                      {formatAddress(c.properties[0] ?? null)}
                      {c._count.properties > 1 && <span className="text-gray-500"> and {c._count.properties - 1} more</span>}
                    </td>
                    <td className="px-4 py-3">{c.owner?.name ?? ""}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCents(balances.get(c.id) ?? 0, { cents: true })}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatYmd(easternYmd(c.createdAt))}</td>
                    {f.business && (
                      <td className="px-4 py-3">
                        {c.business && (
                          <Link href={`/businesses/${c.business.id}`} className="text-brand hover:underline">
                            {c.business.dba || c.business.legalName}
                          </Link>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </form>
      )}
    </>
  );
}
