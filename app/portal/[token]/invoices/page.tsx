import { PortalHeading, PortalShell } from "@/components/portal/portal-shell";
import { formatCents } from "@/lib/money";
import { invoicePill } from "@/lib/portal-status";
import { portalByToken } from "@/lib/services/portal";
import { PortalNotFound, Pill, portalMetadata } from "../portal-parts";

export const metadata = portalMetadata("Invoices");

/** My Invoices: every invoice the company sent this customer. */
export default async function PortalInvoices({ params }: PageProps<"/portal/[token]/invoices">) {
  const { token } = await params;
  const p = await portalByToken(token);
  if (!p) return <PortalNotFound />;
  const owed = p.invoices.reduce((s, i) => s + Math.max(0, i.balanceCents), 0);
  return (
    <PortalShell frame={p.frame} active="invoices">
      <PortalHeading title="Invoices" sub="View and pay your invoices" />
      {owed > 0 && (
        <p className="mb-4 rounded-xl bg-amber-50 px-5 py-3 text-sm font-semibold text-amber-900" data-testid="portal-owed">
          Balance due: {formatCents(owed, { cents: true })}
        </p>
      )}
      {p.invoices.length === 0 ? (
        <p className="rounded-xl bg-white p-6 text-sm text-gray-600 shadow-sm">No invoices yet.</p>
      ) : (
        <ul className="space-y-4" aria-label="Invoices">
          {p.invoices.map((i) => {
            const pill = invoicePill(i.state, i.offlineRequested);
            return (
              <li key={i.token} className="rounded-xl bg-white p-5 shadow-sm">
                <div className="flex justify-end">
                  <Pill label={pill.label} tone={pill.tone} />
                </div>
                <h2 className="text-lg font-bold text-gray-900">Invoice #{i.number}</h2>
                <p className="mt-0.5 text-sm text-gray-500">{i.address || i.title}</p>
                <p className="mt-2 font-semibold text-gray-900 tabular-nums">{formatCents(i.totalCents, { cents: true })}</p>
                {i.balanceCents > 0 && i.balanceCents !== i.totalCents && <p className="text-sm text-gray-500 tabular-nums">{formatCents(i.balanceCents, { cents: true })} left to pay</p>}
                <div className="mt-3 flex justify-end">
                  <a href={`/i/${i.token}`} aria-label={`View invoice ${i.number}`} className="rounded-lg px-5 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90" style={{ backgroundColor: p.frame.company.color }}>
                    View
                  </a>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </PortalShell>
  );
}
