import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import { companyScope } from "@/lib/company-scope";
import { formatAddress } from "@/lib/notifications/discord-embeds";
import { formatPhone } from "@/lib/phone";
import { contactOwners, contactSources, customerBalances, listCustomers } from "@/lib/services/customers";
import { easternYmd } from "@/lib/services/dispatch";
import { createCustomerAction } from "../customer-actions";
import { appSettingsOf } from "@/lib/services/app-settings";
import { ContactTable, type ContactFilters } from "./contact-table";
import { CustomerFields } from "./customer-fields";

export const metadata: Metadata = { title: "Customers" };

export default async function CustomersPage({ searchParams }: PageProps<"/customers">) {
  const { user, current } = await companyScope();
  const sp = await searchParams;
  const q = String(sp.q ?? "");
  const tag = String(sp.tag ?? "");
  if (current.kind === "remodel") {
    const f: ContactFilters = { q, tag, kind: String(sp.kind ?? ""), source: String(sp.source ?? ""), owner: String(sp.owner ?? ""), archived: sp.archived === "1", business: sp.business === "1", status: String(sp.status ?? "") };
    const [rows, sources, owners] = await Promise.all([
      listCustomers(user, { companyKind: current.kind, companyId: current.id, q, tag, kind: f.kind, source: f.source, ownerId: f.owner, archived: f.archived, withBusiness: f.business, status: f.status }),
      contactSources(user, current.id),
      contactOwners(user),
    ]);
    const kinds = (await appSettingsOf(current.id)).contactTypes;
    const balances = await customerBalances(user, current.id, rows.map((r) => r.id), easternYmd(new Date()));
    const exportQs = new URLSearchParams(Object.entries({ q, tag, kind: f.kind, source: f.source, owner: f.owner, archived: f.archived ? "1" : "", business: f.business ? "1" : "", status: f.status }).filter(([, v]) => v)).toString();
    return (
      <div className="w-full px-4 py-5 sm:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-medium text-gray-900">
            Contact List <span className="text-sm font-normal text-gray-500">({rows.length === 300 ? "first 300" : rows.length} contacts)</span>
          </h1>
          <div className="flex flex-wrap justify-end gap-2">
            {user.role === "owner" && (
              <>
                <Link href="/customers/import" className="btn bg-slate-500 text-white hover:bg-slate-600">
                  Import
                </Link>
                <a href={`/customers/export${exportQs ? `?${exportQs}` : ""}`} className="btn bg-slate-500 text-white hover:bg-slate-600">
                  Export
                </a>
              </>
            )}
            <FormDialog button="+ Add Contact" title="Add customer" submit="Add customer" className="btn-primary" wide defaultOpen={sp.new === "1"} action={createCustomerAction}>
              <CustomerFields extra={{ sources, owners, kinds }} />
            </FormDialog>
          </div>
        </div>
        {sp.error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {String(sp.error)}
          </p>
        )}
        <ContactTable rows={rows} f={f} sources={sources} owners={owners} balances={balances} canExport={user.role === "owner"} kinds={kinds} />
      </div>
    );
  }

  const rows = await listCustomers(user, { companyKind: current.kind, companyId: current.id, q, tag });
  return (
    <div className="mx-auto w-full max-w-6xl p-4">
      <div className="flex items-start justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Customers</h1>
        <div className="flex flex-wrap justify-end gap-2">
          {user.role === "owner" && (
            <Link href="/customers/import" className="btn-secondary">
              Import
            </Link>
          )}
          <FormDialog button="Add customer" title="Add customer" submit="Add customer" className="btn-primary" wide defaultOpen={sp.new === "1"} action={createCustomerAction}>
            <CustomerFields />
          </FormDialog>
        </div>
      </div>
      <form action="/customers" className="mt-3 flex max-w-md gap-2">
        {tag && <input type="hidden" name="tag" value={tag} />}
        <input name="q" type="search" defaultValue={q} className="input" aria-label="Search name, phone, email or address" placeholder="Search name, phone, email or address" />
        <button className="btn-secondary">Search</button>
      </form>
      {tag && (
        <p className="mt-2 text-sm">
          Tagged “{tag}”.{" "}
          <Link href="/customers" className="text-brand underline">
            Show everyone
          </Link>
        </p>
      )}
      {rows.length === 0 ? (
        <p className="card mt-4 p-6 text-sm text-gray-600">{q || tag ? "No customers match." : "No customers yet. They're added with their first lead or job."}</p>
      ) : (
        <ul className="card mt-4 divide-y text-sm">
          {rows.map((c) => (
            <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3">
              <div className="min-w-0 flex-1 basis-56">
                <Link href={`/customers/${c.id}`} className="font-medium text-brand hover:underline">
                  {c.name}
                </Link>
                <div className="text-gray-500">
                  {formatAddress(c.properties[0] ?? null)}
                  {c._count.properties > 1 && ` and ${c._count.properties - 1} more`}
                </div>
              </div>
              <span className="flex flex-wrap gap-1">
                {c.doNotService && <Badge label="Do not service" tone="bg-rose-50 text-rose-800" />}
                {c.tags.map((t) => (
                  <Link key={t} href={`/customers?tag=${encodeURIComponent(t)}`}>
                    <Badge label={t} tone="bg-gray-100 text-gray-700" />
                  </Link>
                ))}
              </span>
              {c.phone && (
                <a href={`tel:${c.phone}`} className="whitespace-nowrap underline">
                  {formatPhone(c.phone)}
                </a>
              )}
            </li>
          ))}
        </ul>
      )}
      {rows.length === 300 && <p className="mt-2 text-sm text-gray-600">Showing the first 300. Search to find someone else.</p>}
    </div>
  );
}
