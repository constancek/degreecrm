import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { companyScope } from "@/lib/company-scope";
import { formatYmd } from "@/lib/format";
import { JOB_STATUS_LABEL, JOB_STATUS_TONE } from "@/lib/job-labels";
import { easternYmd } from "@/lib/services/dispatch";
import { workOrderList } from "@/lib/services/job-extras";
import { JOB_EVENT_LABEL } from "@/lib/services/job-schedule";

export const metadata: Metadata = { title: "Work orders" };

/** Bulldog: one printable work order per live job, soonest scheduled first. */
export default async function WorkOrdersPage() {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/home");
  const today = easternYmd(new Date());
  const jobs = await workOrderList(user, current.id, today);

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 sm:p-6">
      <div>
        <h1 className="text-3xl font-semibold tracking-tight">Work orders</h1>
        <p className="text-sm text-gray-500">One per scheduled, in-progress or on-hold job: where, when, the approved scope and photos. No prices. Print them for the crew.</p>
      </div>
      {jobs.length === 0 ? (
        <p className="card p-6 text-center text-gray-500">No live jobs.</p>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-500 uppercase">
              <tr>
                <th className="px-4 py-2">Job</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2">Next on the schedule</th>
                <th className="px-4 py-2">Crew</th>
                <th className="px-4 py-2">
                  <span className="sr-only">Work order</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {jobs.map((j) => (
                <tr key={j.id} className="align-top">
                  <td className="px-4 py-3">
                    <Link href={`/jobs/${j.id}`} className="font-medium text-brand hover:underline">
                      {j.title}
                    </Link>
                    <div className="text-xs text-gray-500">{[j.number, j.customer?.name, j.property && `${j.property.street}, ${j.property.city}`].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="px-4 py-3">
                    <Badge label={JOB_STATUS_LABEL[j.status]} tone={JOB_STATUS_TONE[j.status]} />
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {j.next ? (
                      <>
                        {formatYmd(j.next.startDate)}
                        <span className="block text-xs text-gray-500">
                          {JOB_EVENT_LABEL[j.next.type]}
                          {j.next.title ? `: ${j.next.title}` : ""}
                        </span>
                      </>
                    ) : j._count.events ? (
                      <span className="text-gray-500">Nothing ahead</span>
                    ) : (
                      <Link href={`/jobs/${j.id}?tab=schedule`} className="text-amber-700 underline">
                        Not scheduled
                      </Link>
                    )}
                  </td>
                  <td className="px-4 py-3 text-gray-700">{j.next?.crew.join(", ") || "—"}</td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <Link href={`/jobs/${j.id}/work-order`} className="btn-secondary px-3 py-1.5 text-xs" aria-label={`Work order for ${j.title}`}>
                      Work order
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
