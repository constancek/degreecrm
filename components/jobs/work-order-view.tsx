import type { ReactNode } from "react";
import { PrintButton } from "@/components/ui/print-button";
import { formatYmd } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import type { workOrder } from "@/lib/services/job-extras";
import { JOB_EVENT_LABEL } from "@/lib/services/job-schedule";

const qtyText = (qty: number | null, unit: string) => (qty === null || (qty === 1 && (unit === "ea" || !unit)) ? "" : `${qty} ${unit}`.trim());

type WorkOrder = Omit<Awaited<ReturnType<typeof workOrder>>, "crewToken" | "customer"> & { customer: { name: string; phone: string | null } | null };

/** The crew work order: office page (/jobs/[id]/work-order) and the crew's private link (/wo/[token]). No prices. */
export function WorkOrderView({ wo, fileHref, top }: { wo: WorkOrder; fileHref: (fileId: string) => string; top?: ReactNode }) {
  const p = wo.property;
  const address = p ? `${p.street}, ${p.city}, ${p.state} ${p.zip ?? ""}`.trim() : "";
  const nothing = wo.scope.length === 0 && wo.changes.length === 0;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6 p-6 print:max-w-none print:p-0 print:text-[12px]">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        {top}
        <PrintButton label="Print work order" />
      </div>

      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-gray-300 pb-4">
        <div>
          <p className="text-sm font-semibold text-gray-500">{wo.company.name}</p>
          <h1 className="text-2xl font-semibold tracking-tight">Work order{wo.show.number && wo.job.number ? ` · ${wo.job.number}` : ""}</h1>
          <p className="text-lg">{wo.job.title}</p>
        </div>
        <dl className="text-sm">
          {wo.customer && (
            <div>
              <dt className="inline font-semibold">Customer: </dt>
              <dd className="inline">{wo.customer.name}</dd>
            </div>
          )}
          {wo.customer?.phone && (
            <div>
              <dt className="inline font-semibold">Phone: </dt>
              <dd className="inline">{formatPhone(wo.customer.phone)}</dd>
            </div>
          )}
          {address && (
            <div>
              <dt className="inline font-semibold">Address: </dt>
              <dd className="inline">{address}</dd>
            </div>
          )}
          {[...wo.customerFields, ...wo.jobFields].map((f, n) => (
            <div key={n}>
              <dt className="inline font-semibold">{f.label}: </dt>
              <dd className="inline">{f.shown}</dd>
            </div>
          ))}
          {(wo.job.startDate || wo.job.endDate) && (
            <div>
              <dt className="inline font-semibold">Planned: </dt>
              <dd className="inline">
                {wo.job.startDate ? formatYmd(wo.job.startDate) : "?"} – {wo.job.endDate ? formatYmd(wo.job.endDate) : "?"}
              </dd>
            </div>
          )}
        </dl>
      </header>

      <section aria-labelledby="wo-days">
        <h2 id="wo-days" className="mb-2 text-lg font-semibold">
          Schedule
        </h2>
        {wo.days.length === 0 ? (
          <p className="text-sm text-gray-500">No days on the schedule yet.</p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-gray-300 text-xs text-gray-500">
              <tr>
                <th className="py-1 pr-3">When</th>
                <th className="py-1 pr-3">What</th>
                <th className="py-1">Crew</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-200">
              {wo.days.map((d) => (
                <tr key={d.id} className="align-top">
                  <td className="py-1.5 pr-3 whitespace-nowrap">
                    {formatYmd(d.startDate)}
                    {d.endDate !== d.startDate ? ` – ${formatYmd(d.endDate)}` : ""}
                    {d.startTime ? `, ${d.startTime}${d.endTime ? `–${d.endTime}` : ""}` : ""}
                  </td>
                  <td className="py-1.5 pr-3">
                    <span className="font-medium">{JOB_EVENT_LABEL[d.type]}</span>
                    {d.title ? `: ${d.title}` : ""}
                    {d.notes && <span className="block whitespace-pre-line text-gray-600">{d.notes}</span>}
                  </td>
                  <td className="py-1.5">{d.crew.join(", ") || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section aria-labelledby="wo-scope" className="space-y-4">
        <h2 id="wo-scope" className="text-lg font-semibold">
          Scope of work
        </h2>
        {nothing && <p className="text-sm text-gray-500">No approved proposal on this job yet.</p>}
        {wo.scope.map((q) => (
          <div key={q.number} className="space-y-2">
            <h3 className="font-semibold">
              Proposal {q.number}
              {q.title ? `, ${q.title}` : ""}
              {q.packageName ? `, ${q.packageName}` : ""}
            </h3>
            <ol className="list-decimal space-y-1.5 pl-5 text-sm">
              {q.items.map((i, n) => (
                <li key={n}>
                  <span className="font-medium">{i.name}</span>
                  {qtyText(i.qty, i.unit) && <span className="text-gray-600"> ({qtyText(i.qty, i.unit)})</span>}
                  {i.description && <span className="block whitespace-pre-line text-gray-700">{i.description}</span>}
                </li>
              ))}
            </ol>
            {q.clientNote && <p className="text-sm whitespace-pre-line text-gray-700">{q.clientNote}</p>}
            {q.crewNote && (
              <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-sm whitespace-pre-line">
                <span className="font-semibold">Crew note: </span>
                {q.crewNote}
              </p>
            )}
          </div>
        ))}
        {wo.changes.map((c) => (
          <div key={c.number} className="space-y-2">
            <h3 className="font-semibold">
              Change order {c.number}
              {c.title ? `, ${c.title}` : ""}
            </h3>
            <ul className="list-disc space-y-1.5 pl-5 text-sm">
              {c.items.map((i, n) => (
                <li key={n}>
                  {i.credit && <span className="font-semibold text-red-700">Credit (check with the office): </span>}
                  <span className="font-medium">{i.name}</span>
                  {qtyText(i.qty, i.unit) && <span className="text-gray-600"> ({qtyText(i.qty, i.unit)})</span>}
                  {i.description && <span className="block whitespace-pre-line text-gray-700">{i.description}</span>}
                </li>
              ))}
            </ul>
          </div>
        ))}
        {wo.job.notes && (
          <div>
            <h3 className="font-semibold">Job notes</h3>
            <p className="text-sm whitespace-pre-line">{wo.job.notes}</p>
          </div>
        )}
      </section>

      {wo.tasks.length > 0 && (
        <section aria-labelledby="wo-tasks">
          <h2 id="wo-tasks" className="mb-2 text-lg font-semibold">
            Checklist
          </h2>
          <ul className="space-y-1 text-sm">
            {wo.tasks.map((t) => (
              <li key={t.id} className="flex items-start gap-2">
                <span aria-hidden className="mt-0.5 inline-block size-4 shrink-0 rounded border border-gray-500 text-center text-[10px] leading-4">
                  {t.done ? "✓" : ""}
                </span>
                <span className={t.done ? "text-gray-500 line-through" : ""}>{t.title}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {wo.photos.length > 0 && (
        <section aria-labelledby="wo-photos" className="break-inside-avoid">
          <h2 id="wo-photos" className="mb-2 text-lg font-semibold">
            Photos and drawings
          </h2>
          <div className="grid grid-cols-2 gap-3">
            {wo.photos.map((f) =>
              f.contentType.startsWith("image/") ? (
                <figure key={f.id} className="break-inside-avoid">
                  {/* eslint-disable-next-line @next/next/no-img-element -- private file served by our own route */}
                  <img src={fileHref(f.id)} alt={f.name} className="max-h-72 w-full rounded border border-gray-200 object-contain" />
                  <figcaption className="mt-1 text-xs text-gray-600">{f.name}</figcaption>
                </figure>
              ) : (
                <p key={f.id} className="text-sm">
                  PDF:{" "}
                  <a href={fileHref(f.id)} target="_blank" rel="noreferrer" className="text-brand underline">
                    {f.name}
                  </a>
                </p>
              ),
            )}
          </div>
        </section>
      )}

      <p className="border-t border-gray-300 pt-3 text-xs text-gray-500">No prices on this page. Questions about the scope go to the office{wo.company.phone ? ` at ${formatPhone(wo.company.phone)}` : ""}.</p>
    </div>
  );
}
