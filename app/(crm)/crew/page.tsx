import type { Metadata } from "next";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { FilterBar } from "@/components/ui/filter-bar";
import { companyScope } from "@/lib/company-scope";
import { DOC_LABEL, WORKER_KIND_LABEL, WORKER_STATUS_LABEL, WORKER_STATUS_TONE, daysUntil, payLine } from "@/lib/crew-labels";
import { formatYmd } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { listCrew } from "@/lib/services/crew";

export const metadata: Metadata = { title: "Crew" };

const FILTERS = [
  { key: "active", label: "Active" },
  { key: "submitted", label: "Ready for review" },
  { key: "waiting", label: "Waiting on them" },
  { key: "approved", label: "Approved" },
  { key: "inactive", label: "Inactive" },
];

export default async function CrewPage({ searchParams }: PageProps<"/crew">) {
  const { user, current } = await companyScope();
  const sp = await searchParams;
  const q = String(sp.q ?? "");
  const filter = FILTERS.find((f) => f.key === sp.show)?.key ?? "active";
  const crew = await listCrew(user, { companyId: current.id, filter, q });
  return (
    <div className="mx-auto w-full max-w-6xl p-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">Crew</h1>
        <Link href="/crew/new" className="btn-primary">
          Add crew member
        </Link>
      </div>
      <FilterBar path="/crew" filters={FILTERS} filter={filter} q={q} placeholder="Search name, trade, phone" />
      {crew.length === 0 ? (
        <p className="card mt-4 p-6 text-sm text-gray-600">{q ? `No one matches “${q}”.` : filter === "active" ? `No crew for ${current.shortName} yet. Add someone and they fill in their own W-9, ID and agreement from their phone.` : "No one here."}</p>
      ) : (
        <div className="card mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-b text-left text-xs text-gray-600">
              <tr>
                <th className="px-4 py-2 font-medium">Name</th>
                <th className="px-4 py-2 font-medium">Paperwork</th>
                <th className="px-4 py-2 font-medium">Pay</th>
                <th className="px-4 py-2 font-medium">Phone</th>
                <th className="px-4 py-2 font-medium">Expiring</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {crew.map((w) => {
                const soon = w.documents.filter((d) => daysUntil(d.expiresOn!) <= 30).sort((a, b) => a.expiresOn!.localeCompare(b.expiresOn!))[0];
                return (
                  <tr key={w.id}>
                    <td className="px-4 py-3">
                      <Link href={`/crew/${w.id}`} className="font-medium text-brand hover:underline">
                        {w.firstName} {w.lastName}
                      </Link>
                      <div className="text-xs text-gray-500">{[WORKER_KIND_LABEL[w.kind], w.trade, w.businessName].filter(Boolean).join(" · ")}</div>
                    </td>
                    <td className="px-4 py-3">
                      <Badge label={WORKER_STATUS_LABEL[w.status]} tone={WORKER_STATUS_TONE[w.status]} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">{payLine(w)}</td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">
                      <a href={`tel:${w.phone}`}>{formatPhone(w.phone)}</a>
                    </td>
                    <td className="px-4 py-3 text-xs text-amber-800">
                      {soon && `${DOC_LABEL[soon.kind]} ${daysUntil(soon.expiresOn!) < 0 ? "expired" : "expires"} ${formatYmd(soon.expiresOn)}`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
