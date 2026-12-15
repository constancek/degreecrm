import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import Link from "next/link";
import { PortalMenu } from "@/components/portal/portal-menu";
import { CHANGE_ORDER_STATUS_LABEL, QUOTE_STATUS_LABEL } from "@/lib/quote-math";
import { INVOICE_STATE_LABEL } from "@/lib/invoice-labels";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { easternYmd } from "@/lib/services/dispatch";
import { portalByToken } from "@/lib/services/portal";

// Bulldog customers: Bulldog's tab icon and name, not Degree's.
export const metadata: Metadata = { title: { absolute: "Your project | Bulldog Remodel Group" }, referrer: "no-referrer", icons: iconsFor("remodel") };

const money = (c: number) => formatCents(c, { cents: true });

function Row({ href, title, sub, amount, note }: { href: string; title: string; sub: string; amount: string; note?: string }) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 py-3">
      <div>
        <Link href={href} className="font-medium text-gray-900 underline decoration-gray-300 underline-offset-2 hover:decoration-gray-900">
          {title}
        </Link>
        <p className="text-sm text-gray-500">{sub}</p>
      </div>
      <div className="text-right">
        <div className="font-semibold tabular-nums">{amount}</div>
        {note && <div className="text-xs font-medium text-amber-700">{note}</div>}
      </div>
    </li>
  );
}

/** A customer's portal: everything the company sent them, by private link. */
export default async function PortalPage({ params }: PageProps<"/portal/[token]">) {
  const { token } = await params;
  const p = await portalByToken(token);
  if (!p) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
        <h1 className="text-xl font-semibold">We can&apos;t find that page</h1>
        <p className="mt-2 text-gray-600">Check that you opened the whole link, or ask the office for a new one.</p>
      </main>
    );
  }
  const owed = p.invoices.reduce((s, i) => s + Math.max(0, i.balanceCents), 0);
  const day = (d: Date) => formatYmd(easternYmd(d));

  return (
    <div data-theme="remodel" className="min-h-screen bg-gray-100">
      <main className="mx-auto w-full max-w-2xl space-y-4 p-4 sm:py-10">
        <PortalMenu links={p.links} />
        <header className="rounded-xl bg-white p-5 shadow-sm" style={{ borderTop: `4px solid ${p.company.color || "#111827"}` }}>
          <p className="text-sm font-semibold text-gray-500">{p.company.name}</p>
          <h1 className="text-2xl font-semibold tracking-tight">Hi {p.customer.name.split(/\s+/)[0]}</h1>
          <p className="text-gray-600">Your proposals, changes and invoices with us, all in one place.</p>
          {owed > 0 && (
            <p className="mt-3 rounded-md bg-amber-50 p-3 text-sm font-medium text-amber-900" data-testid="portal-owed">
              Balance due: {money(owed)}
            </p>
          )}
        </header>

        <section id="proposals" aria-label="Proposals" className="scroll-mt-4 rounded-xl bg-white px-5 py-3 shadow-sm">
          <h2 className="pt-2 text-lg font-semibold">Proposals</h2>
          {p.quotes.length === 0 ? (
            <p className="py-3 text-sm text-gray-600">No proposals yet. We&apos;ll add yours as soon as it&apos;s ready.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {p.quotes.map((q) => (
                <Row key={q.token} href={`/q/${q.token}`} title={`${q.title}, ${q.number}`} sub={`${q.expired ? "Expired" : q.status === "sent" ? "Waiting for your answer" : QUOTE_STATUS_LABEL[q.status]}, ${day(q.date)}`} amount={money(q.totalCents)} note={q.status === "sent" && !q.expired ? "Needs your answer" : undefined} />
              ))}
            </ul>
          )}
        </section>

        {p.changeOrders.length > 0 && (
          <section aria-label="Change orders" className="rounded-xl bg-white px-5 py-3 shadow-sm">
            <h2 className="pt-2 text-lg font-semibold">Change orders</h2>
            <ul className="divide-y divide-gray-100">
              {p.changeOrders.map((c) => (
                <Row key={c.token} href={`/co/${c.token}`} title={`${c.title || "Change order"}, ${c.number}`} sub={`${c.status === "sent" ? "Waiting for your approval" : CHANGE_ORDER_STATUS_LABEL[c.status]}, ${day(c.date)}`} amount={money(c.totalCents)} note={c.status === "sent" ? "Needs your approval" : undefined} />
              ))}
            </ul>
          </section>
        )}

        <section id="invoices" aria-label="Invoices" className="scroll-mt-4 rounded-xl bg-white px-5 py-3 shadow-sm">
          <h2 className="pt-2 text-lg font-semibold">Invoices</h2>
          {p.invoices.length === 0 ? (
            <p className="py-3 text-sm text-gray-600">No invoices yet.</p>
          ) : (
            <ul className="divide-y divide-gray-100">
              {p.invoices.map((i) => (
                <Row key={i.token} href={`/i/${i.token}`} title={`${i.title}, Invoice ${i.number}`} sub={`${INVOICE_STATE_LABEL[i.state]}, due ${formatYmd(i.dueOn)}`} amount={money(i.totalCents)} note={i.balanceCents > 0 ? `${money(i.balanceCents)} left to pay` : undefined} />
              ))}
            </ul>
          )}
        </section>

        <p className="text-center text-sm text-gray-500">Questions? Call {p.company.name}{p.company.phone ? ` at ${formatPhone(p.company.phone)}` : ""}.</p>
      </main>
    </div>
  );
}
