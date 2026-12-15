import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { companyScope } from "@/lib/company-scope";
import { tomorrowAt8 } from "@/lib/eastern";
import { formatDateTime } from "@/lib/format";
import { BLAST_METHOD_LABEL, BLAST_STATUS_LABEL, BLAST_STATUS_TONE, getBlast, previewAudience } from "@/lib/services/blasts";
import { contactOwners, contactSources } from "@/lib/services/customers";
import { sampleValues } from "@/lib/services/drips";
import { ActionButton } from "@/components/ui/action-button";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import * as A from "../../blast-actions";
import { appSettingsOf } from "@/lib/services/app-settings";
import { BlastFields } from "../blast-fields";

export const metadata: Metadata = { title: "Blast" };

const RECIPIENT_STATUS: Record<string, string> = { pending: "Waiting", running: "Sending", sent: "Sent", skipped: "Skipped", failed: "Failed" };

/** One blast: a draft to edit, test and send, or what went out to whom. Owner only. */
export default async function BlastPage({ params }: PageProps<"/blasts/[id]">) {
  const { id } = await params;
  const { user, current } = await companyScope();
  if (current.kind !== "remodel" || user.role !== "owner") redirect("/home");
  const data = await getBlast(user, current.id, id).catch(() => null);
  if (!data) redirect("/blasts");
  const { blast: b, counts } = data;
  const draft = b.status === "draft";
  const companyId = current.id;
  const [reach, sources, owners] = draft ? await Promise.all([previewAudience(user, companyId, b.method, b.audience), contactSources(user, companyId), contactOwners(user)]) : [null, [], []];
  const kinds = (await appSettingsOf(companyId)).contactTypes;
  const sample = sampleValues(current, user);
  const n = reach?.contacts ?? 0;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-4 px-4 py-5 sm:px-6">
      <Link href="/blasts" className="text-sm text-gray-600 hover:underline">
        ← Blasts
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">{b.name}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-600">
            <Badge label={BLAST_STATUS_LABEL[b.status] ?? b.status} tone={BLAST_STATUS_TONE[b.status] ?? ""} />
            <span>{BLAST_METHOD_LABEL[b.method] ?? b.method}</span>
            {b.status === "scheduled" && b.sendAt && <span>Goes out {formatDateTime(b.sendAt)}</span>}
            {b.finishedAt && <span>Finished {formatDateTime(b.finishedAt)}</span>}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {draft && (
            <>
              <FormDialog button="Edit" title="Edit blast" wide action={A.saveBlastAction.bind(null, companyId, b.id)}>
                <BlastFields blast={b} sample={sample} sources={sources} owners={owners} kinds={kinds} />
              </FormDialog>
              <FormDialog button="Send test" title="Send a test" submit="Send test" action={A.testBlastAction.bind(null, companyId, b.id)}>
                <p className="text-sm text-gray-600">Sends this blast once, with sample values, to you. Test mode still applies.</p>
                {b.method !== "sms" && (
                  <label className="block">
                    <span className="label">Email</span>
                    <input name="email" type="email" defaultValue={user.email} className="input mt-1 w-full" />
                  </label>
                )}
                {b.method !== "email" && (
                  <label className="block">
                    <span className="label">Phone</span>
                    <input name="phone" type="tel" className="input mt-1 w-full" />
                  </label>
                )}
              </FormDialog>
              <FormDialog button="Schedule" title="Schedule blast" submit="Schedule" action={A.scheduleBlastAction.bind(null, companyId, b.id)}>
                <label className="block">
                  <span className="label">Send at (Eastern time)</span>
                  <input type="datetime-local" name="sendAt" aria-label="Send at (Eastern time)" defaultValue={tomorrowAt8()} required className="input mt-1 w-auto" />
                </label>
                <p className="text-sm text-gray-600">The {n} contacts who match now are the ones who get it. Texts wait for 9 am–8 pm, Monday–Saturday.</p>
              </FormDialog>
              {n > 0 && (
                <ActionButton className="btn-primary" action={A.sendBlastNowAction.bind(null, companyId, b.id)} ask={`Send "${b.name}" to ${n} contact${n === 1 ? "" : "s"} now? This can't be undone.`}>
                  Send now
                </ActionButton>
              )}
            </>
          )}
          {(b.status === "scheduled" || b.status === "sending") && (
            <ActionButton action={A.cancelBlastAction.bind(null, companyId, b.id)} ask="Cancel this blast? Messages not sent yet won't go out.">
              Cancel blast
            </ActionButton>
          )}
          {!draft && <ActionButton action={A.duplicateBlastAction.bind(null, companyId, b.id)}>Duplicate</ActionButton>}
          {(draft || b.status === "cancelled") && (
            <ActionButton action={A.deleteBlastAction.bind(null, companyId, b.id)} ask="Delete this blast?">
              Delete
            </ActionButton>
          )}
        </div>
      </div>

      {data.emailProblem && b.method !== "sms" && draft && <p className="border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">This email can&apos;t go out yet: {data.emailProblem}</p>}
      {data.sendMode === "test" && <p className="border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">{current.shortName} is in test mode: only the test addresses and numbers in Settings get it; everyone else is listed as skipped.</p>}

      <section role="region" aria-label="Audience" className="card space-y-1 p-4">
        <h2 className="text-sm font-semibold text-gray-900">Who gets it</h2>
        <p className="text-sm text-gray-700">{b.audienceText}</p>
        {reach ? (
          <>
            <p className="text-sm text-gray-900">
              <strong>{reach.contacts}</strong> contact{reach.contacts === 1 ? "" : "s"} match
              {b.method !== "sms" && <> · {reach.reach.email} can get the email</>}
              {b.method !== "email" && <> · {reach.reach.sms} can get the text</>}
            </p>
            {Object.keys(reach.skipped).length > 0 && (
              <p className="text-xs text-gray-600">
                Will be skipped:{" "}
                {Object.entries(reach.skipped)
                  .map(([why, k]) => `${why} (${k})`)
                  .join(", ")}
              </p>
            )}
            {reach.sample.length > 0 && (
              <p className="text-xs text-gray-600">
                {reach.sample.join(", ")}
                {reach.contacts > reach.sample.length ? ` and ${reach.contacts - reach.sample.length} more` : ""}
              </p>
            )}
          </>
        ) : (
          <p className="text-sm text-gray-900">
            {counts.total} message{counts.total === 1 ? "" : "s"}: {counts.sent} sent · {counts.skipped} skipped · {counts.failed} failed
            {counts.pending > 0 && <> · {counts.pending} to go</>}
            {b.method !== "sms" && <> · {counts.opened} opened</>}
          </p>
        )}
      </section>

      <section role="region" aria-label="Message" className="card space-y-3 p-4">
        <h2 className="text-sm font-semibold text-gray-900">Message</h2>
        {b.method !== "sms" && (
          <div className="text-sm">
            <p className="font-semibold">{b.subject || <span className="text-gray-500">No subject yet</span>}</p>
            <p className="whitespace-pre-wrap text-gray-800">{b.body || <span className="text-gray-500">No email message yet</span>}</p>
          </div>
        )}
        {b.method !== "email" && (
          <div className="border-t border-gray-200 pt-2 text-sm">
            <p className="text-xs text-gray-600">Text</p>
            <p className="whitespace-pre-wrap text-gray-800">{b.smsBody || <span className="text-gray-500">No text message yet</span>}</p>
          </div>
        )}
      </section>

      {!draft && (
        <section role="region" aria-label="Recipients" className="card overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-left text-gray-600">
              <tr>
                <th className="px-3 py-2 font-medium">Contact</th>
                <th className="px-3 py-2 font-medium">By</th>
                <th className="px-3 py-2 font-medium">To</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Note</th>
              </tr>
            </thead>
            <tbody>
              {data.recipients.map((r) => (
                <tr key={r.id} className="border-b border-gray-100 last:border-0">
                  <td className="px-3 py-2">
                    <Link href={`/customers/${r.customer.id}`} className="underline-offset-2 hover:underline">
                      {r.customer.name}
                    </Link>
                  </td>
                  <td className="px-3 py-2">{r.channel === "sms" ? "Text" : "Email"}</td>
                  <td className="px-3 py-2 text-gray-700">{r.to || "—"}</td>
                  <td className="px-3 py-2">
                    {RECIPIENT_STATUS[r.status] ?? r.status}
                    {r.opened && <span className="ml-1 text-xs text-green-800">· opened</span>}
                  </td>
                  <td className="px-3 py-2 text-xs text-gray-600">{r.status === "sent" ? (r.sentAt ? formatDateTime(r.sentAt) : "") : r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {counts.total > data.recipients.length && <p className="p-3 text-xs text-gray-600">Showing the first {data.recipients.length} of {counts.total}.</p>}
        </section>
      )}
    </div>
  );
}
