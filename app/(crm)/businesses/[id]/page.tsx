import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ActionButton } from "@/components/ui/action-button";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import { companyScope } from "@/lib/company-scope";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { ForbiddenError, NotFoundError } from "@/lib/services/actor";
import { businessBalances, businessName, getBusiness } from "@/lib/services/businesses";
import { listCustomers } from "@/lib/services/customers";
import { easternYmd } from "@/lib/services/dispatch";
import { addBusinessContactAction, archiveBusinessAction, primaryContactAction, removeBusinessContactAction, updateBusinessAction } from "../../business-actions";
import { BusinessFields } from "../business-fields";
import { AddContactFields } from "./add-contact-fields";

export const metadata: Metadata = { title: "Business" };

export default async function BusinessPage({ params }: PageProps<"/businesses/[id]">) {
  const { user, current } = await companyScope();
  const { id } = await params;
  const b = await getBusiness(user, id).catch((e) => {
    if (e instanceof NotFoundError || e instanceof ForbiddenError) notFound();
    throw e;
  });
  const [balance, people] = await Promise.all([businessBalances(user, b.companyId, [b.id], easternYmd(new Date())), listCustomers(user, { companyKind: current.kind, companyId: b.companyId })]);
  const others = people.filter((p) => !b.contacts.some((c) => c.id === p.id));
  const line = (s: string, u: string, c: string, st: string, z: string) => [[s, u].filter(Boolean).join(" "), c, [st, z].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const address = line(b.street, b.unit, b.city, b.state, b.zip);
  const billing = b.billingSame ? "Same as address" : line(b.billStreet, b.billUnit, b.billCity, b.billState, b.billZip);

  return (
    <div className="mx-auto grid w-full max-w-6xl gap-4 p-4">
      <nav aria-label="Breadcrumb" className="text-sm text-gray-500">
        <Link href="/businesses" className="text-brand hover:underline">
          Businesses
        </Link>
        {" › "}
        {b.legalName}
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-3xl font-semibold tracking-tight">{b.legalName}</h1>
          {b.industry && <Badge label={b.industry} tone="bg-gray-100 text-gray-700" />}
          {b.archivedAt && <Badge label="Archived" tone="bg-gray-200 text-gray-700" />}
        </div>
        <div className="flex flex-wrap gap-2">
          <FormDialog button="Edit" title={`Edit ${b.legalName}`} wide action={updateBusinessAction.bind(null, b.id)}>
            <BusinessFields b={{ ...b, email: b.email ?? "", phone: b.phone ? formatPhone(b.phone) : "" }} />
          </FormDialog>
          <ActionButton className="btn-secondary" ask={b.archivedAt ? undefined : `Archive ${b.legalName}? It leaves the list (tick Show archived to see it). Its contacts stay as they are.`} action={archiveBusinessAction.bind(null, b.companyId, b.id, !b.archivedAt)}>
            {b.archivedAt ? "Bring back" : "Archive"}
          </ActionButton>
        </div>
      </div>
      <section aria-label="Balance" className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-lg border border-brand/30 bg-brand/10 p-4">
          <div className="text-xs font-medium text-gray-600">Balance</div>
          <div className="mt-1 text-2xl font-semibold tabular-nums">{formatCents(balance.get(b.id) ?? 0, { cents: true })}</div>
          <div className="text-xs text-gray-500">What its contacts owe on sent invoices.</div>
        </div>
        <div className="card p-4">
          <div className="text-xs font-medium text-gray-600">Contacts</div>
          <div className="mt-1 text-2xl font-semibold">{b.contacts.length}</div>
        </div>
      </section>
      <section aria-label="Business details" className="card p-5">
        <h2 className="font-semibold">Business details</h2>
        <dl className="mt-3 grid gap-4 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {(
            [
              ["Legal name", b.legalName],
              ["DBA", b.dba],
              ["Name on documents", businessName(b)],
              ["Email", b.email ?? ""],
              ["Phone", b.phone ? formatPhone(b.phone) : ""],
              ["Address", address],
              ["Billing address", billing],
              ["Created", `${formatYmd(easternYmd(b.createdAt))}${b.createdByName ? ` by ${b.createdByName}` : ""}`],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs font-medium text-gray-500">{k}</dt>
              <dd className="mt-1 break-words">{v || "—"}</dd>
            </div>
          ))}
        </dl>
        {b.notes && <p className="mt-3 text-sm whitespace-pre-line">{b.notes}</p>}
      </section>
      <section aria-label="Contacts" className="card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">Contacts</h2>
          <FormDialog button="+ Add contact" title={`Add a contact to ${b.legalName}`} submit="Add contact" action={addBusinessContactAction.bind(null, b.id)}>
            <AddContactFields people={others.map((p) => ({ id: p.id, name: p.name }))} />
          </FormDialog>
        </div>
        {b.contacts.length === 0 ? (
          <p className="mt-2 text-sm text-gray-600">No contacts yet.</p>
        ) : (
          <ul className="mt-2 divide-y text-sm">
            {b.contacts.map((c) => (
              <li key={c.id} aria-label={c.name} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-2">
                <Link href={`/customers/${c.id}`} className="font-medium text-brand hover:underline">
                  {c.name}
                </Link>
                {b.primaryContactId === c.id && <Badge label="Primary" tone="bg-emerald-50 text-emerald-800" />}
                {c.archivedAt && <Badge label="Archived" tone="bg-gray-200 text-gray-700" />}
                <span className="text-gray-600">{[c.phone ? formatPhone(c.phone) : "", c.email ?? ""].filter(Boolean).join(" · ")}</span>
                <span className="ml-auto flex gap-3">
                  {b.primaryContactId !== c.id && (
                    <ActionButton className="text-xs text-brand underline" action={primaryContactAction.bind(null, b.id, c.id)}>
                      Make primary
                    </ActionButton>
                  )}
                  <ActionButton className="text-xs text-red-700 underline" ask={`Take ${c.name} off ${b.legalName}? They stay a customer.`} action={removeBusinessContactAction.bind(null, b.id, c.id)}>
                    Remove
                  </ActionButton>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
