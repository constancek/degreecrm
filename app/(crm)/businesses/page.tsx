import type { Metadata } from "next";
import Link from "next/link";
import { FormDialog } from "@/components/ui/form-dialog";
import { SelectAll } from "@/components/ui/select-all";
import { companyScope } from "@/lib/company-scope";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { INDUSTRIES, businessBalances, listBusinesses } from "@/lib/services/businesses";
import { listCustomers } from "@/lib/services/customers";
import { easternYmd } from "@/lib/services/dispatch";
import { bulkArchiveBusinessesAction, createBusinessAction } from "../business-actions";
import { BusinessFields } from "./business-fields";

export const metadata: Metadata = { title: "Businesses" };

export default async function BusinessesPage({ searchParams }: PageProps<"/businesses">) {
  const { user, current } = await companyScope();
  const sp = await searchParams;
  const q = String(sp.q ?? "");
  const industry = String(sp.industry ?? "");
  const archived = sp.archived === "1";
  const [rows, people] = await Promise.all([listBusinesses(user, current.id, { q, industry, archived }), listCustomers(user, { companyKind: current.kind, companyId: current.id })]);
  const balances = await businessBalances(user, current.id, rows.map((r) => r.id), easternYmd(new Date()));
  const qs = new URLSearchParams(Object.entries({ q, industry, archived: archived ? "1" : "" }).filter(([, v]) => v)).toString();
  const addr = (b: (typeof rows)[number]) => [[b.street, b.unit].filter(Boolean).join(" "), b.city, [b.state, b.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");

  return (
    <div className="w-full px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-medium text-gray-900">Businesses</h1>
        <div className="flex flex-wrap gap-2">
          <a href={`/businesses/export${qs ? `?${qs}` : ""}`} className="btn-secondary">
            Export
          </a>
          <FormDialog button="+ New Business" title="New Business" submit="Save business" className="btn-primary" wide defaultOpen={sp.new === "1"} action={createBusinessAction.bind(null, current.id)}>
            <BusinessFields contacts={people.map((p) => ({ id: p.id, name: p.name }))} />
          </FormDialog>
        </div>
      </div>
      <p className="mt-2 max-w-3xl text-sm text-gray-600">A business is its own record, so a commercial account with several contacts lives in one place instead of as separate contacts.</p>
      {sp.error && (
        <p role="alert" className="mt-3 text-sm text-red-700">
          {String(sp.error)}
        </p>
      )}
      <form key={qs} action="/businesses" aria-label="Filter businesses" className="mt-4 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-gray-50/60 p-4">
        <input name="q" type="search" defaultValue={q} className="input max-w-64" aria-label="Search businesses" placeholder="Search businesses…" />
        <select name="industry" defaultValue={industry} aria-label="Industry" className="input max-w-64">
          <option value="">All industries</option>
          {INDUSTRIES.map((i) => (
            <option key={i}>{i}</option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="archived" value="1" defaultChecked={archived} /> Show archived
        </label>
        <button className="btn-primary ml-auto px-6">Filter</button>
        {qs && (
          <Link href="/businesses" className="btn-secondary">
            Clear
          </Link>
        )}
      </form>
      {rows.length === 0 ? (
        <p className="mt-4 rounded-lg border border-gray-200 p-6 text-sm text-gray-600">{qs ? "No businesses match." : "No businesses yet. Create your first one to get started."}</p>
      ) : (
        <form action={bulkArchiveBusinessesAction.bind(null, current.id)} aria-label="Businesses" className="mt-4">
          <input type="hidden" name="back" value={qs} />
          <details className="relative mb-2 inline-block">
            <summary className="btn-secondary cursor-pointer list-none">Bulk actions</summary>
            <div className="absolute z-10 mt-1 grid min-w-48 gap-1 border bg-white p-2 shadow">
              <button formAction="/businesses/export" formMethod="get" className="btn-secondary text-left">
                Export selected
              </button>
              <button className="btn-secondary text-left">Archive selected</button>
            </div>
          </details>
          <div className="overflow-x-auto rounded-lg border border-gray-200">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-left text-[11px] font-semibold text-gray-600">
                <tr>
                  <th className="w-8 px-3 py-3">
                    <SelectAll label="Select all businesses" />
                  </th>
                  <th className="px-4 py-3">Business</th>
                  <th className="px-4 py-3">DBA</th>
                  <th className="px-4 py-3">Industry</th>
                  <th className="px-4 py-3">Business address</th>
                  <th className="px-4 py-3">Primary contact</th>
                  <th className="px-4 py-3">Contact phone</th>
                  <th className="px-4 py-3">Contact email</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {rows.map((b) => (
                  <tr key={b.id} className="align-top hover:bg-gray-50/70">
                    <td className="px-3 py-3">
                      <input type="checkbox" name="id" value={b.id} aria-label={`Select ${b.legalName}`} />
                    </td>
                    <td className="px-4 py-3">
                      <Link href={`/businesses/${b.id}`} className="font-medium text-brand hover:underline">
                        {b.legalName}
                      </Link>
                      {b.archivedAt && <span className="ml-2 rounded bg-gray-200 px-1.5 py-0.5 text-[11px] font-medium text-gray-700">Archived</span>}
                    </td>
                    <td className="px-4 py-3">{b.dba}</td>
                    <td className="px-4 py-3">{b.industry}</td>
                    <td className="px-4 py-3">{addr(b)}</td>
                    <td className="px-4 py-3">
                      {b.primaryContact && (
                        <Link href={`/customers/${b.primaryContact.id}`} className="hover:underline">
                          {b.primaryContact.name}
                        </Link>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">{b.primaryContact?.phone ? formatPhone(b.primaryContact.phone) : ""}</td>
                    <td className="px-4 py-3 break-all">{b.primaryContact?.email ?? ""}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatCents(balances.get(b.id) ?? 0, { cents: true })}</td>
                    <td className="px-4 py-3 whitespace-nowrap">{formatYmd(easternYmd(b.createdAt))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </form>
      )}
    </div>
  );
}
