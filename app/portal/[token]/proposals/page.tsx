import { PortalHeading, PortalShell } from "@/components/portal/portal-shell";
import { IconCalendar, IconEye } from "@/components/portal/icons";
import { proposalPill } from "@/lib/portal-status";
import { portalByToken } from "@/lib/services/portal";
import { PortalNotFound, Pill, portalMetadata } from "../portal-parts";

export const metadata = portalMetadata("My Proposals");

const day = (d: Date) => d.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", year: "numeric" });

/** My Proposals: every proposal the company sent this customer. */
export default async function PortalProposals({ params }: PageProps<"/portal/[token]/proposals">) {
  const { token } = await params;
  const p = await portalByToken(token);
  if (!p) return <PortalNotFound />;
  return (
    <PortalShell frame={p.frame} active="proposals">
      <PortalHeading title="My Proposals" sub="View and manage your project proposals" />
      {p.quotes.length === 0 ? (
        <p className="rounded-xl bg-white p-6 text-sm text-gray-600 shadow-sm">No proposals yet. We&apos;ll add yours here as soon as it&apos;s ready.</p>
      ) : (
        <ul className="space-y-4" aria-label="Proposals">
          {p.quotes.map((q) => {
            const pill = proposalPill(q.status, q.expired, q.jobStatus);
            return (
              <li key={q.token} className="flex items-start justify-between gap-4 rounded-xl border-l-4 bg-white p-5 shadow-sm" style={{ borderLeftColor: pill.stripe }}>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-sm text-gray-500">
                    <Pill label={pill.label} tone={pill.tone} dot />
                    Proposal #{q.number}
                  </p>
                  <h2 className="mt-2 text-lg font-bold text-gray-900">{q.street || q.title}</h2>
                  <p className="mt-0.5 text-sm text-gray-500">{q.street ? q.title : `Proposal #${q.number}`}</p>
                  <p className="mt-2 flex items-center gap-1.5 text-sm text-gray-500">
                    <IconCalendar /> {day(q.date)}
                  </p>
                </div>
                <a href={`/q/${q.token}`} aria-label={`View proposal ${q.number}`} className="flex shrink-0 items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-90" style={{ backgroundColor: p.frame.company.color }}>
                  <IconEye /> View
                </a>
              </li>
            );
          })}
        </ul>
      )}
    </PortalShell>
  );
}
