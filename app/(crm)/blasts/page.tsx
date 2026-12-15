import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { formatDateTime } from "@/lib/format";
import { BLAST_METHOD_LABEL as METHOD_LABEL, BLAST_STATUS_LABEL, BLAST_STATUS_TONE as STATUS_TONE, describeAudience, listBlasts } from "@/lib/services/blasts";
import { contactOwners, contactSources } from "@/lib/services/customers";
import { sampleValues } from "@/lib/services/drips";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import { startBlastAction } from "../blast-actions";
import { appSettingsOf } from "@/lib/services/app-settings";
import { BlastFields } from "./blast-fields";

export const metadata: Metadata = { title: "Blasts" };

/** Bulldog blasts (DripJobs "Blast"): one email / text to many contacts. Owner only. */
export default async function BlastsPage() {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel" || user.role !== "owner") redirect("/home");
  const [data, sources, owners] = await Promise.all([listBlasts(user, current.id), contactSources(user, current.id), contactOwners(user)]);
  const kinds = (await appSettingsOf(current.id)).contactTypes;
  const sample = sampleValues(current, user);
  const ownerName = new Map(owners.map((o) => [o.id, o.name]));
  const start = (
    <FormDialog button="+ Start Blast" title="Start Blast" submit="Save draft" className="btn-primary" wide action={startBlastAction.bind(null, current.id)}>
      <BlastFields sample={sample} sources={sources} owners={owners} kinds={kinds} />
    </FormDialog>
  );

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 px-4 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Blasts</h1>
          <p className="mt-0.5 max-w-2xl text-sm text-gray-600">One email or text to many contacts at once: newsletters, announcements, seasonal offers. Contacts who opted out of blasts, email or texts are skipped, and every email has an unsubscribe link.</p>
        </div>
        {start}
      </div>
      {data.emailProblem && (
        <p className="border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          Email blasts can&apos;t go out yet: {data.emailProblem}
        </p>
      )}
      {data.sendMode === "test" && (
        <p className="border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">
          {current.shortName} is in test mode: blasts only reach the test addresses and numbers in{" "}
          <Link href="/settings?section=email" className="underline">
            Settings
          </Link>
          . Everyone else is listed as skipped.
        </p>
      )}

      {data.blasts.length === 0 ? (
        <div className="card flex flex-col items-center gap-2 p-10 text-center">
          <p className="text-lg text-gray-800">No blasts yet</p>
          <p className="text-sm text-gray-600">Create your first blast to start reaching your customers.</p>
          {start}
        </div>
      ) : (
        <div className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-left text-gray-600">
              <tr>
                <th className="px-3 py-2 font-medium">Blast</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Created by</th>
                <th className="px-3 py-2 font-medium">Who</th>
                <th className="px-3 py-2 text-right font-medium">Sent</th>
                <th className="px-3 py-2 text-right font-medium">Skipped</th>
                <th className="px-3 py-2 text-right font-medium">Opened</th>
                <th className="px-3 py-2 font-medium">When</th>
              </tr>
            </thead>
            <tbody>
              {data.blasts.map((b) => (
                <tr key={b.id} className="border-b border-gray-100 last:border-0">
                  <td className="px-3 py-2">
                    <Link href={`/blasts/${b.id}`} className="font-medium text-gray-900 underline-offset-2 hover:underline">
                      {b.name}
                    </Link>
                    <div className="text-xs text-gray-600">{METHOD_LABEL[b.method] ?? b.method}</div>
                  </td>
                  <td className="px-3 py-2">
                    <Badge label={BLAST_STATUS_LABEL[b.status] ?? b.status} tone={STATUS_TONE[b.status] ?? ""} />
                    {b.pending > 0 && b.status === "sending" && <div className="text-xs text-gray-600">{b.pending} to go</div>}
                  </td>
                  <td className="px-3 py-2 text-gray-700">{b.createdByName}</td>
                  <td className="px-3 py-2 text-gray-700">{describeAudience(b.audience, { owner: b.audience.ownerId ? ownerName.get(b.audience.ownerId) : undefined })}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{b.status === "draft" ? "—" : b.sent}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{b.status === "draft" ? "—" : b.skipped + b.failed}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{b.method === "sms" || b.status === "draft" ? "—" : b.opened}</td>
                  <td className="px-3 py-2 text-gray-700">{b.finishedAt ? formatDateTime(b.finishedAt) : b.sendAt ? formatDateTime(b.sendAt) : `Draft, ${formatDateTime(b.updatedAt)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
