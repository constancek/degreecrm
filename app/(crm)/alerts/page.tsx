import type { Metadata } from "next";
import Link from "next/link";
import { formatDateTime } from "@/lib/format";
import { listAlerts } from "@/lib/services/alerts";
import { requireOffice } from "@/lib/session";
import { MarkSeen } from "./mark-seen";

export const metadata: Metadata = { title: "Alerts" };

export default async function AlertsPage() {
  const user = await requireOffice();
  const { items } = await listAlerts(user);
  const newest = items[0]?.at;
  const fresh = items.filter((a) => a.isNew).length;
  return (
    <div className="mx-auto w-full max-w-3xl p-4">
      <h1 className="text-2xl font-semibold tracking-tight">Alerts</h1>
      <p className="mt-1 text-sm text-gray-600">
        What customers did, newest first: requests, estimates and proposals opened, signed or declined, change requests and payments.{" "}
        {fresh ? `${fresh} new since you last looked.` : "Nothing new since you last looked."}
      </p>
      {newest && <MarkSeen upTo={newest.toISOString()} />}
      {items.length === 0 ? (
        <p className="card mt-4 p-4 text-sm text-gray-600">No alerts yet. They show up here when a customer does something.</p>
      ) : (
        <ol className="card mt-4 divide-y" aria-label="Alerts">
          {items.map((a) => {
            const inner = (
              <>
                <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <span className="font-medium">
                    {a.isNew && <span className="mr-2 bg-brand px-1.5 py-0.5 text-[11px] font-semibold text-white">New</span>}
                    {a.what}
                    {a.who ? `: ${a.who}` : ""}
                  </span>
                  <span className="text-xs text-gray-500">{formatDateTime(a.at)}</span>
                </div>
                <p className="text-sm text-gray-600">{[...new Set([a.company, a.about, a.body].filter(Boolean))].join(", ")}</p>
              </>
            );
            return (
              <li key={a.id}>
                {a.href ? (
                  <Link href={a.href} className="block px-4 py-3 hover:bg-gray-50">
                    {inner}
                  </Link>
                ) : (
                  <div className="px-4 py-3">{inner}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
