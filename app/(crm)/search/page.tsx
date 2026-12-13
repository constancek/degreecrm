import type { Metadata } from "next";
import Link from "next/link";
import { companyScope } from "@/lib/company-scope";
import { formatAddress } from "@/lib/notifications/discord-embeds";
import { formatPhone } from "@/lib/phone";
import { listCustomers } from "@/lib/services/customers";
import { searchLeads } from "@/lib/services/leads";
import { listRemodelJobs } from "@/lib/services/remodel-jobs";

export const metadata: Metadata = { title: "Search" };

const LIMIT = 10;

/** The "Search records" box at the top of every page: customers, plus leads (Degree) or jobs (Bulldog). */
export default async function SearchPage({ searchParams }: PageProps<"/search">) {
  const { user, current } = await companyScope();
  const q = String((await searchParams).q ?? "").trim();
  const service = current.kind === "service";

  const [customers, leads, jobs] = q
    ? await Promise.all([
        listCustomers(user, { companyKind: current.kind, companyId: current.id, q }),
        service ? searchLeads(user, q, { limit: LIMIT }) : Promise.resolve([]),
        service ? Promise.resolve([]) : listRemodelJobs(user, { companyId: current.id, filter: "all", q }),
      ])
    : [[], [], []];
  const none = q && !customers.length && !leads.length && !jobs.length;

  return (
    <div className="mx-auto w-full max-w-5xl p-4 sm:p-6">
      <h1 className="text-2xl font-semibold tracking-tight">Search</h1>
      <form action="/search" role="search" className="mt-4 flex max-w-xl gap-2">
        <input name="q" type="search" defaultValue={q} className="input" aria-label="Search for" placeholder="Name, phone, email, address or job number" autoFocus={!q} />
        <button className="btn-primary">Search</button>
      </form>

      {!q && <p className="mt-6 text-sm text-gray-600">Type a name, phone number, email, street or job number.</p>}
      {none && <p className="card mt-6 p-6 text-sm text-gray-600">Nothing matches “{q}”.</p>}

      {customers.length > 0 && (
        <Section title="Customers" count={customers.length} more={customers.length > LIMIT ? `/customers?q=${encodeURIComponent(q)}` : undefined}>
          {customers.slice(0, LIMIT).map((c) => (
            <Row key={c.id} href={`/customers/${c.id}`} title={c.name} sub={[formatAddress(c.properties[0] ?? null), c.phone ? formatPhone(c.phone) : "", c.email].filter(Boolean).join(" · ")} />
          ))}
        </Section>
      )}
      {leads.length > 0 && (
        <Section title="Leads and jobs" count={leads.length}>
          {leads.map((l) => (
            <Row key={l.id} href={`/leads/${l.id}`} title={l.title || l.customer.name} sub={[l.customer.name, formatAddress(l.property), l.stage.replaceAll("_", " ")].filter(Boolean).join(" · ")} />
          ))}
        </Section>
      )}
      {jobs.length > 0 && (
        <Section title="Jobs" count={jobs.length} more={jobs.length > LIMIT ? `/jobs?show=all&q=${encodeURIComponent(q)}` : undefined}>
          {jobs.slice(0, LIMIT).map((j) => (
            <Row key={j.id} href={`/jobs/${j.id}`} title={`${j.number} · ${j.title}`} sub={[j.customer?.name, formatAddress(j.property), j.status.replaceAll("_", " ")].filter(Boolean).join(" · ")} />
          ))}
        </Section>
      )}
    </div>
  );
}

function Section({ title, count, more, children }: { title: string; count: number; more?: string; children: React.ReactNode }) {
  return (
    <section className="mt-6">
      <h2 className="flex items-baseline gap-2 text-sm font-semibold text-gray-700">
        {title} <span className="font-normal text-gray-500">{count}</span>
        {more && (
          <Link href={more} className="ml-auto font-normal text-brand hover:underline">
            See all
          </Link>
        )}
      </h2>
      <ul className="card mt-2 divide-y">{children}</ul>
    </section>
  );
}

function Row({ href, title, sub }: { href: string; title: string; sub: string }) {
  return (
    <li>
      <Link href={href} className="block px-4 py-3 hover:bg-gray-50">
        <div className="font-medium text-gray-900">{title}</div>
        {sub && <div className="mt-0.5 text-sm text-gray-500">{sub}</div>}
      </Link>
    </li>
  );
}
