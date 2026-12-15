import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Badge } from "@/components/ui/badge";
import { companyScope } from "@/lib/company-scope";
import { DOC_LABEL, PAYOUT_LABEL, WORKER_KIND_LABEL, WORKER_STATUS_LABEL, WORKER_STATUS_TONE, daysUntil, payLine, type DocInfo } from "@/lib/crew-labels";
import { formatDateTime, formatYmd } from "@/lib/format";
import { formatPhone } from "@/lib/phone";
import { NotFoundError } from "@/lib/services/actor";
import { getCrewMember } from "@/lib/services/crew";
import { TAX_CLASSES } from "@/lib/w9";
import { AddFileButton, DeleteFileButton, EditWorkerButton, EmployeeBar, Reveal, ReviewBar } from "../crew-parts";

export const metadata: Metadata = { title: "Crew member" };

export default async function CrewMemberPage({ params }: PageProps<"/crew/[id]">) {
  const { user, companies: mine } = await companyScope();
  const { id } = await params;
  const { worker: w, w9, payout, agreements, documents, log, companies, link, required } = await getCrewMember(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const owner = user.role === "owner";
  const ids = documents.filter((d) => d.kind.startsWith("id_"));
  const others = documents.filter((d) => !d.kind.startsWith("id_"));
  const company = (cid: string) => companies.find((c) => c.id === cid)?.name ?? cid;

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4 p-4">
      <div>
        <Link href="/crew" className="text-sm text-brand hover:underline">
          ← Crew
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">
            {w.firstName} {w.lastName}
          </h1>
          <Badge label={WORKER_STATUS_LABEL[w.status]} tone={WORKER_STATUS_TONE[w.status]} />
          <div className="sm:ml-auto">
            <EditWorkerButton
              id={w.id}
              companies={mine.map(({ id, name }) => ({ id, name }))}
              worker={{ kind: w.kind, firstName: w.firstName, lastName: w.lastName, phone: formatPhone(w.phone), email: w.email, trade: w.trade, payType: w.payType, payRateCents: w.payRateCents, companyIds: w.companyIds, notes: w.notes, street: w.street, city: w.city, state: w.state, zip: w.zip }}
            />
          </div>
        </div>
        <p className="text-sm text-gray-600">
          {[WORKER_KIND_LABEL[w.kind], w.trade, w.businessName, payLine(w)].filter(Boolean).join(", ")}
          {", "}
          <a href={`tel:${w.phone}`} className="underline">
            {formatPhone(w.phone)}
          </a>
        </p>
      </div>

      {w.kind === "employee" ? <EmployeeBar id={w.id} active={w.status !== "inactive"} /> : <ReviewBar id={w.id} status={w.status} link={link} reviewNote={w.reviewNote} ready={required.every((r) => r.ok)} />}

      <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0 space-y-4">
          {(w.kind !== "employee" || ids.length > 0) && <Section title="Photo ID">
            {ids.length ? (
              <div className="grid gap-3 sm:grid-cols-2">
                {ids.map((d) => (
                  <div key={d.id} className="overflow-hidden rounded-md border">
                    <a href={`/crew/files/${d.id}`} target="_blank" rel="noreferrer" className="block">
                      {/^image\/(jpeg|png|webp)$/.test(d.mime) ? (
                        // eslint-disable-next-line @next/next/no-img-element -- private file behind the office login
                        <img src={`/crew/files/${d.id}`} alt={DOC_LABEL[d.kind]} className="h-56 w-full bg-gray-100 object-contain" />
                      ) : (
                        <span className="block p-4 text-sm text-brand underline">Open {d.filename}</span>
                      )}
                    </a>
                    <div className="flex justify-between border-t px-3 py-1.5 text-xs text-gray-600">
                      {DOC_LABEL[d.kind]}
                      <DeleteFileButton workerId={w.id} docId={d.id} />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Empty>Not sent yet.</Empty>
            )}
          </Section>}

          {w.kind !== "employee" && (
            <>
          <Section
            title="W-9"
            action={
              w9 && owner ? (
                <a className="btn-secondary" href={`/crew/${w.id}/w9`} target="_blank" rel="noreferrer">
                  Open W-9 PDF
                </a>
              ) : null
            }
          >
            {w9 ? (
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                <Item k="Name" v={w9.legalName} />
                <Item k="Business name" v={w9.businessName || "None"} />
                <Item k="Taxed as" v={[TAX_CLASSES.find((t) => t.value === w9.taxClass)?.label, w9.llcClass && `(${w9.llcClass})`, w9.otherClass].filter(Boolean).join(" ")} />
                <div>
                  <dt className="text-gray-600">{w9.tinType === "ssn" ? "SSN or ITIN" : "EIN"}</dt>
                  <dd>{owner ? <Reveal id={w.id} what="tin" masked={`ending ${w9.tinLast4}`} /> : `ending ${w9.tinLast4}`}</dd>
                </div>
                <Item k="Address" v={`${w9.street}, ${w9.city}, ${w9.state} ${w9.zip}`} />
                <Item k="Signed" v={`${w9.signatureName}, ${formatDateTime(w9.signedAt)}`} />
                {(w9.exemptPayeeCode || w9.fatcaCode) && <Item k="Exemptions" v={[w9.exemptPayeeCode && `Payee ${w9.exemptPayeeCode}`, w9.fatcaCode && `FATCA ${w9.fatcaCode}`].filter(Boolean).join(", ")} />}
                {w9.backupWithholding && <p className="rounded-md bg-rose-50 p-2 text-rose-800 sm:col-span-2">The IRS told them they&apos;re subject to backup withholding. Ask your accountant before paying them.</p>}
              </dl>
            ) : (
              <Empty>Not signed yet.</Empty>
            )}
          </Section>

          <Section title="Agreements">
            {agreements.length ? (
              <ul className="divide-y text-sm">
                {agreements.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span>
                      {company(a.companyId)}, version {a.version}
                      {a.version !== companies.find((c) => c.id === a.companyId)?.agreementVersion && <span className="text-amber-800"> (older version)</span>}
                      <span className="block text-xs text-gray-500">
                        Signed by {a.signatureName}, {formatDateTime(a.signedAt)}
                      </span>
                    </span>
                    <a className="text-brand underline" href={`/crew/${w.id}/agreements/${a.id}`} target="_blank" rel="noreferrer">
                      Signed copy
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty>Not signed yet.</Empty>
            )}
          </Section>
            </>
          )}

          <Section title={w.kind === "employee" ? "License and other files" : "Insurance, license and other files"} action={<AddFileButton workerId={w.id} />}>
            {others.length ? (
              <ul className="divide-y text-sm">
                {others.map((d) => {
                  const info = d.info as DocInfo;
                  const days = d.expiresOn ? daysUntil(d.expiresOn) : null;
                  return (
                    <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                      <span>
                        <a href={`/crew/files/${d.id}`} target="_blank" rel="noreferrer" className="text-brand underline">
                          {DOC_LABEL[d.kind]}
                        </a>
                        <span className="block text-xs text-gray-500">
                          {[info.carrier, info.policyNumber && `Policy ${info.policyNumber}`, info.licenseNumber && `License ${info.licenseNumber}`, info.licenseState, info.note, !d.fromWorker && `added by ${d.addedByName}`].filter(Boolean).join(", ")}
                        </span>
                      </span>
                      <span className="flex items-center gap-3">
                        {days !== null && (
                          <span className={days < 0 ? "font-medium text-red-700" : days <= 30 ? "text-amber-800" : "text-gray-600"}>
                            {days < 0 ? "Expired" : "Expires"} {formatYmd(d.expiresOn)}
                          </span>
                        )}
                        <DeleteFileButton workerId={w.id} docId={d.id} />
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty>None. These are optional.</Empty>
            )}
          </Section>
        </div>

        <aside className="space-y-4">
          {w.kind !== "employee" && (
            <>
          <Section title="Required">
            <ul className="space-y-1 text-sm">
              {required.map((r) => (
                <li key={r.label} className="flex justify-between">
                  {r.label}
                  <span className={r.ok ? "text-emerald-700" : "text-gray-500"}>{r.ok ? "Done" : "Missing"}</span>
                </li>
              ))}
            </ul>
          </Section>
          <Section title="Gets paid by">
            {payout ? (
              <div className="text-sm">
                <p className="font-medium">{PAYOUT_LABEL[payout.method]}</p>
                {payout.handle && <p>{payout.handle}</p>}
                {payout.mailAddress && <p className="whitespace-pre-line">{payout.mailAddress}</p>}
                {payout.method === "direct_deposit" && (
                  <>
                    <p>{[payout.bankName, payout.accountType].filter(Boolean).join(", ")}</p>
                    {owner ? <Reveal id={w.id} what="bank" masked={`Account ending ${payout.accountLast4}`} /> : `Account ending ${payout.accountLast4}`}
                  </>
                )}
              </div>
            ) : (
              <Empty>Not set yet.</Empty>
            )}
          </Section>
            </>
          )}
          <Section title="Details">
            <dl className="space-y-2 text-sm">
              <Item k="Works for" v={companies.map((c) => c.name).join(", ")} />
              {w.email && <Item k="Email" v={w.email} />}
              {w.street && <Item k="Address" v={[w.street, w.city, `${w.state} ${w.zip}`.trim()].filter(Boolean).join(", ")} />}
              {w.emergencyName && <Item k="Emergency contact" v={`${w.emergencyName} ${formatPhone(w.emergencyPhone)}`} />}
              {w.approvedAt && <Item k={w.kind === "employee" ? "Added" : "Approved"} v={`${formatDateTime(w.approvedAt)} by ${w.approvedByName}`} />}
              {w.notes && <Item k="Office notes" v={w.notes} />}
            </dl>
          </Section>
          <Section title="Activity">
            <ul className="max-h-96 space-y-2 overflow-y-auto text-sm">
              {log.map((l) => (
                <li key={l.id}>
                  {l.action}
                  {l.detail && <span className="text-gray-600">: {l.detail}</span>}
                  <div className="text-xs text-gray-500">
                    {l.actorName}, {formatDateTime(l.createdAt)}
                  </div>
                </li>
              ))}
            </ul>
          </Section>
        </aside>
      </div>
    </div>
  );
}

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
const Empty = ({ children }: { children: React.ReactNode }) => <p className="text-sm text-gray-600">{children}</p>;
const Item = ({ k, v }: { k: string; v: string }) => (
  <div>
    <dt className="text-gray-600">{k}</dt>
    <dd className="whitespace-pre-line">{v}</dd>
  </div>
);
