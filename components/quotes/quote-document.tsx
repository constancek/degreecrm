"use client";

// A Bulldog proposal as the customer sees it: pick a package and add-ons, read the scope and terms, approve and sign.
// The office's "Customer view" draws the same thing without the approve buttons.

import { Fragment, useCallback, useMemo, useState, useTransition } from "react";
import ReactMarkdown from "react-markdown";
import { SignaturePad, type SignatureValue } from "@/app/p/[token]/signature-pad";
import { Modal } from "@/lib/client/modal";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { TrustIcon } from "@/components/quotes/trust-icon";
import { DEFAULT_SECTION_ORDER, documentCategoryLabel, videoEmbedUrl, type ProposalBrand } from "@/lib/company-look";
import { QUOTE_STATUS_LABEL, formatPct, includedItems, itemCents, optionalItems, quoteTotals, type ClientFile, type ClientQuote } from "@/lib/quote-math";

const usd = (c: number) => formatCents(c, { cents: true });

/** Photos and PDFs the office put on one line. */
function LineFileList({ files, base, name }: { files: ClientFile[]; base: string; name: string }) {
  if (!files.length) return null;
  return (
    <ul aria-label={`Attachments for ${name}`} className="flex flex-wrap gap-2 px-4 pb-3">
      {files.map((f) => (
        <li key={f.id}>
          <a href={`${base}/files/${f.id}`} target="_blank" rel="noreferrer" className="block border border-gray-200 p-1 text-sm text-brand hover:bg-gray-50">
            {f.contentType.startsWith("image/") ? (
              // eslint-disable-next-line @next/next/no-img-element -- private file, streamed by our own route
              <img src={`${base}/files/${f.id}`} alt={f.name} className="h-20 w-28 object-cover" />
            ) : (
              <span className="block px-2 py-3">{f.name}</span>
            )}
          </a>
        </li>
      ))}
    </ul>
  );
}
type Result = Promise<{ error?: string } | undefined>;
export type QuoteHandlers = {
  accept: (input: { packageId: string | null; optionIds: string[]; name: string; email: string; termsAccepted: true; esignConsent: true; signature: SignatureValue }) => Result;
  reject: (reason: string) => Result;
  changes: (text: string) => Result;
};

/** Plain text keeps its line breaks; markdown lists and bold still work. */
export function Text({ children }: { children: string }) {
  return (
    <div className="space-y-2 text-sm leading-relaxed text-gray-700 [&_ol]:list-decimal [&_ol]:pl-5 [&_strong]:font-semibold [&_strong]:text-gray-900 [&_ul]:list-disc [&_ul]:pl-5">
      <ReactMarkdown>{children.replace(/\r/g, "").replace(/([^\n])\n(?!\n)/g, "$1  \n")}</ReactMarkdown>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return <h2 className="mb-3 text-lg font-semibold text-gray-900">{children}</h2>;
}

export function QuoteDocument({ q, base, handlers, preview, brand }: { q: ClientQuote; base: string; handlers?: QuoteHandlers; preview?: boolean; brand?: ProposalBrand }) {
  const order = brand?.order ?? DEFAULT_SECTION_ORDER;
  const embed = q.videoUrl ? videoEmbedUrl(q.videoUrl) : null;
  const decided = q.accepted ?? null;
  const [packageId, setPackageId] = useState<string | null>(decided?.packageId ?? q.packages[0]?.id ?? null);
  const [optionIds, setOptionIds] = useState<string[]>(decided?.optionIds ?? []);
  const [dialog, setDialog] = useState<"" | "approve" | "reject" | "changes">("");
  const [notice, setNotice] = useState("");
  const totals = useMemo(() => quoteTotals(q, { packageId, optionIds }), [q, packageId, optionIds]);
  const open = q.status === "sent" && !q.expired && Boolean(handlers);
  const pkg = q.packages.find((p) => p.id === totals.packageId) ?? null;
  const included = includedItems(q.items, totals.packageId);
  const optional = optionalItems(q.items, totals.packageId);
  const elsewhere = pkg && !pkg.hideNotIncluded ? q.items.filter((i) => !i.optional && i.packageId && i.packageId !== pkg.id) : [];
  const showLinePrices = !q.flags.quantityOnly;
  const statusLabel = q.expired ? "Expired" : QUOTE_STATUS_LABEL[q.status];

  const toggle = (id: string) => setOptionIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  return (
    <div className="pb-28">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!q.flags.hideTopDeposit && totals.depositCents > 0 && q.status !== "accepted" ? (
          <p className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700">Only {usd(totals.depositCents)} deposit</p>
        ) : (
          <span />
        )}
        <div className="flex flex-wrap gap-2">
          {open && (
            <button type="button" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700" onClick={() => setDialog("approve")}>
              Approve
            </button>
          )}
          <a href={`${base}/pdf`} className="rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            Download Proposal PDF
          </a>
        </div>
      </div>

      {notice && (
        <p role="status" className="mt-4 rounded-md bg-emerald-50 p-3 font-medium text-emerald-900">
          {notice}
        </p>
      )}
      {q.accepted && (
        <div role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
          <p className="font-semibold">
            Approved {q.accepted.method === "staff" ? "" : "and signed "}by {q.accepted.signerName} on {new Date(q.accepted.at).toLocaleDateString("en-US", { timeZone: "America/New_York", dateStyle: "long" })}. Thank you!
          </p>
          {totals.depositCents > 0 && <p className="mt-1 text-sm">The deposit to start is {usd(totals.depositCents)}. We&apos;ll send the deposit invoice.</p>}
          {q.company.payInstructions && <p className="mt-1 text-sm">{q.company.payInstructions}</p>}
          {q.accepted.hasImage && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`${base}/signature`} alt={`Signature of ${q.accepted.signerName}`} className="mt-3 h-16 rounded border border-emerald-200 bg-white p-1" />
          )}
        </div>
      )}
      {q.rejected && (
        <p role="status" className="mt-4 rounded-md bg-gray-100 p-3 text-gray-800">
          You declined this proposal{q.rejected.reason ? `: "${q.rejected.reason}"` : ""}. Contact us any time if you change your mind.
        </p>
      )}
      {q.status === "archived" && <p className="mt-4 rounded-md bg-gray-100 p-3 text-gray-800">This proposal is no longer active. Please contact us for a current one.</p>}
      {q.expired && <p className="mt-4 rounded-md bg-amber-50 p-3 text-amber-900">This proposal expired on {formatYmd(q.expiresOn)}. Please contact us for an updated one.</p>}

      <article className="mt-4 overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
        {brand?.hero && (
          // eslint-disable-next-line @next/next/no-img-element -- the company's own banner picture
          <img src={brand.hero} alt="" className="h-40 w-full object-cover sm:h-56" />
        )}
        <header className="p-5 text-white sm:p-6" style={{ backgroundColor: q.company.color }}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            {brand?.logo ? (
              // eslint-disable-next-line @next/next/no-img-element -- the company's logo
              <img src={brand.logo} alt={q.company.name} className="h-14 w-auto max-w-[12rem] rounded bg-white object-contain p-1.5" />
            ) : (
              <p className="text-xl font-semibold">{q.company.name}</p>
            )}
            <div className="text-right">
              <span className="inline-flex rounded-full bg-white/90 px-2.5 py-0.5 text-xs font-semibold text-gray-900">{statusLabel}</span>
              <p className="mt-1 text-3xl font-bold">Proposal</p>
            </div>
          </div>
          <dl className="mt-5 grid grid-cols-3 gap-3 border-t border-white/25 pt-4 text-sm">
            <div>
              <dt className="text-xs opacity-75">Proposal #</dt>
              <dd className="font-semibold">{q.number}</dd>
            </div>
            <div>
              <dt className="text-xs opacity-75">Date</dt>
              <dd className="font-semibold">{formatYmd(q.date, new Date(0))}</dd>
            </div>
            <div>
              <dt className="text-xs opacity-75">{q.expiresOn && q.status === "sent" ? "Valid until" : "Status"}</dt>
              <dd className="font-semibold">{q.expiresOn && q.status === "sent" ? formatYmd(q.expiresOn, new Date(0)) : statusLabel}</dd>
            </div>
          </dl>
        </header>
        <div className="grid gap-4 border-b border-gray-200 bg-gray-50 p-5 text-sm sm:grid-cols-3">
          <div>
            <p className="text-xs text-gray-500">Prepared for</p>
            <p className="font-semibold text-gray-900">{q.customer.name}</p>
            {q.customer.email && <p className="text-gray-600">{q.customer.email}</p>}
            {q.customer.phone && <p className="text-gray-600">{formatPhone(q.customer.phone)}</p>}
          </div>
          <div>
            <p className="text-xs text-gray-500">Project location</p>
            <p className="font-semibold text-gray-900">{q.address || "—"}</p>
          </div>
          <div>
            <p className="text-xs text-gray-500">Company</p>
            <p className="font-semibold text-gray-900">{q.company.name}</p>
            {q.company.phone && <p className="text-gray-600">{formatPhone(q.company.phone)}</p>}
          </div>
        </div>
        <div className="space-y-8 p-5 sm:p-6">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900">{q.title}</h1>
          </div>

          {order.map((key) => {
            switch (key) {
              case "note":
                return q.clientNote ? (
                  <section key={key} aria-label="Note">
                    <Text>{q.clientNote}</Text>
                  </section>
                ) : null;
              case "trust":
                return brand?.trust ? (
                  <section key={key} aria-label="Why choose us" className="grid gap-3 sm:grid-cols-3">
                    {brand.trust.map((t) => (
                      <div key={t.title} className="rounded-lg border border-gray-200 p-4 text-center">
                        <span className="mx-auto flex size-12 items-center justify-center rounded-full text-white" style={{ backgroundColor: q.company.color }}>
                          <TrustIcon name={t.icon} />
                        </span>
                        <p className="mt-2 font-semibold text-gray-900">{t.title}</p>
                        <p className="mt-1 text-sm text-gray-600">{t.description}</p>
                      </div>
                    ))}
                  </section>
                ) : null;
              case "about":
                return brand?.about || brand?.proof ? (
                  <section key={key} aria-label={brand.about?.heading ?? "About us"} className="space-y-4">
                    {brand.about && (
                      <div className="grid items-start gap-4 sm:grid-cols-[1fr_16rem]">
                        <div>
                          <SectionTitle>{brand.about.heading}</SectionTitle>
                          <Text>{brand.about.body}</Text>
                        </div>
                        {brand.aboutPhoto && (
                          // eslint-disable-next-line @next/next/no-img-element -- the company's own picture
                          <img src={brand.aboutPhoto} alt="" className="w-full rounded-lg object-cover" />
                        )}
                      </div>
                    )}
                    {brand.proof && (
                      <dl className="grid grid-cols-3 gap-2 rounded-lg p-4 text-center text-white" style={{ backgroundColor: q.company.color }}>
                        <div>
                          <dd className="text-2xl font-bold">{brand.proof.projects}</dd>
                          <dt className="text-xs opacity-90">Projects completed</dt>
                        </div>
                        <div>
                          <dd className="text-2xl font-bold">{brand.proof.years}</dd>
                          <dt className="text-xs opacity-90">Years in business</dt>
                        </div>
                        <div>
                          <dd className="text-2xl font-bold">{brand.proof.rating}</dd>
                          <dt className="text-xs opacity-90">Customer rating</dt>
                        </div>
                      </dl>
                    )}
                  </section>
                ) : null;
              case "packages":
                return (
                  <Fragment key={key}>
          {q.packages.length > 0 && (
                      <section aria-labelledby="pk">
                        <SectionTitle>
                          <span id="pk">{q.accepted ? "Your package" : "Choose your package"}</span>
                        </SectionTitle>
                        <div role="radiogroup" aria-label="Packages" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                          {q.packages.map((p) => {
                            const t = quoteTotals(q, { packageId: p.id, optionIds });
                            const chosen = p.id === totals.packageId;
                            return (
                              <button
                                key={p.id}
                                type="button"
                                role="radio"
                                aria-checked={chosen}
                                disabled={Boolean(q.accepted)}
                                onClick={() => setPackageId(p.id)}
                                className={`rounded-lg border-2 p-4 text-left transition ${chosen ? "border-emerald-500 bg-emerald-50" : "border-gray-200 bg-white hover:border-gray-300"} disabled:cursor-default`}
                              >
                                <span className="flex items-center justify-between gap-2">
                                  <span className="font-semibold text-gray-900">{p.name}</span>
                                  {chosen && <span className="text-xs font-semibold text-emerald-700">Selected</span>}
                                </span>
                                {p.description && <span className="mt-1 block text-sm text-gray-600">{p.description}</span>}
                                {!q.flags.hideTotal && <span className="mt-2 block text-lg font-semibold text-gray-900">{usd(t.totalCents)}</span>}
                              </button>
                            );
                          })}
                        </div>
                      </section>
                    )}
                  </Fragment>
                );
              case "lines":
                return (
                  <Fragment key={key}>
          <section aria-labelledby="li">
                      <SectionTitle>
                        <span id="li">Line Items</span>
                      </SectionTitle>
                      <ul className="space-y-3">
                        {included.map((i) => (
                          <LineItem key={i.id} name={i.name} description={i.description} right={i.textOnly || !showLinePrices ? (i.qty !== 1 && !i.textOnly ? `${i.qty} ${i.unit}` : "") : usd(itemCents(i))} sub={!i.textOnly && i.qty !== 1 && showLinePrices ? `${i.qty} ${i.unit} × ${usd(i.unitCents)}` : ""} files={i.files} base={base} />
                        ))}
                        {pkg && pkg.priceCents !== null && showLinePrices && (
                          <li className="flex justify-between rounded-lg border border-gray-200 px-4 py-3 text-sm font-semibold">
                            <span>{pkg.name} package price</span>
                            <span>{usd(pkg.priceCents)}</span>
                          </li>
                        )}
                        {elsewhere.map((i) => (
                          <li key={i.id} className="flex justify-between rounded-lg border border-dashed border-gray-200 px-4 py-3 text-sm text-gray-400">
                            <span>{i.name}</span>
                            <span>Not in this package</span>
                          </li>
                        ))}
                      </ul>
                    </section>

                    {optional.length > 0 && (
                      <section aria-labelledby="opt">
                        <SectionTitle>
                          <span id="opt">Optional add-ons</span>
                        </SectionTitle>
                        <ul className="space-y-3">
                          {optional.map((i) => (
                            <li key={i.id} className="rounded-lg border border-gray-200 p-4">
                              <label className="flex items-start gap-3">
                                <input type="checkbox" className="mt-1 size-5" checked={optionIds.includes(i.id)} disabled={Boolean(q.accepted)} onChange={() => toggle(i.id)} aria-label={`Add ${i.name}`} />
                                <span className="flex-1">
                                  <span className="flex justify-between gap-2 font-semibold text-gray-900">
                                    <span>{i.name}</span>
                                    <span>+{usd(itemCents(i))}</span>
                                  </span>
                                  {i.description && (
                                    <span className="mt-1 block">
                                      <Text>{i.description}</Text>
                                    </span>
                                  )}
                                </span>
                              </label>
                              <LineFileList files={i.files} base={base} name={i.name} />
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </Fragment>
                );
              case "sections":
                return (
                  <Fragment key={key}>
          {q.sections.map((s) => (
                      <section key={s.id} aria-label={s.title}>
                        <SectionTitle>{s.title}</SectionTitle>
                        <Text>{s.body}</Text>
                      </section>
                    ))}
                  </Fragment>
                );
              case "media":
                return (
                  <Fragment key={key}>
          {q.files.length > 0 && (
                      <section aria-labelledby="files">
                        <SectionTitle>
                          <span id="files">Attachments</span>
                        </SectionTitle>
                        <ul className="flex flex-wrap gap-3">
                          {q.files.map((f) => (
                            <li key={f.id}>
                              <a href={`${base}/files/${f.id}`} target="_blank" rel="noreferrer" className="block rounded-lg border border-gray-200 p-2 text-sm text-brand hover:bg-gray-50">
                                {f.contentType.startsWith("image/") ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img src={`${base}/files/${f.id}`} alt={f.name} className="h-28 w-40 rounded object-cover" />
                                ) : (
                                  <span className="block px-2 py-6">{f.name}</span>
                                )}
                              </a>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </Fragment>
                );
              case "video":
                return embed ? (
                  <section key={key} aria-labelledby="vid">
                    <SectionTitle>
                      <span id="vid">Video</span>
                    </SectionTitle>
                    <div className="aspect-video overflow-hidden rounded-lg bg-black">
                      <iframe src={embed} title="Proposal video" className="size-full" allow="fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
                    </div>
                  </section>
                ) : q.videoUrl ? (
                  <section key={key} aria-label="Video">
                    <a href={q.videoUrl} target="_blank" rel="noreferrer" className="text-brand underline">
                      Watch the video
                    </a>
                  </section>
                ) : null;
              case "documents":
                return brand && brand.documents.length > 0 ? (
                  <section key={key} aria-labelledby="docs">
                    <SectionTitle>
                      <span id="docs">Company documents</span>
                    </SectionTitle>
                    <ul className="grid gap-2 sm:grid-cols-2">
                      {brand.documents.map((d) => (
                        <li key={d.id}>
                          <a href={d.href} target="_blank" rel="noreferrer" className="flex justify-between gap-2 rounded-lg border border-gray-200 px-4 py-3 text-sm hover:bg-gray-50">
                            <span className="font-medium text-brand">{d.name}</span>
                            <span className="text-gray-500">{documentCategoryLabel(d.category)}</span>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </section>
                ) : null;
            }
          })}

          <section aria-labelledby="inv" className="rounded-xl bg-gray-50 p-4 sm:p-5">
            <SectionTitle>
              <span id="inv">Your Investment</span>
            </SectionTitle>
            <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
              <dl className="divide-y divide-gray-100 text-sm">
                <Row label="Line items" value={usd(totals.subtotalCents)} />
                {totals.discountCents > 0 && <Row label={`${q.discountLabel || "Discount"}${q.discountBps ? ` (${formatPct(q.discountBps)})` : ""}`} value={`-${usd(totals.discountCents)}`} />}
                {totals.taxCents > 0 && <Row label={`Tax (${formatPct(q.taxRateBps)})`} value={usd(totals.taxCents)} />}
                {totals.depositCents > 0 && (
                  <div className="flex justify-between bg-blue-50 px-4 py-3 font-semibold text-blue-800">
                    <dt>Deposit to start</dt>
                    <dd>{usd(totals.depositCents)}</dd>
                  </div>
                )}
                {q.flags.showSchedule &&
                  totals.schedule.slice(1).map((s) => <Row key={s.label} label={`${s.label}${q.flags.showSchedulePct ? ` (${formatPct(s.percentBps)})` : ""}`} value={usd(s.cents)} />)}
              </dl>
              {!q.flags.hideTotal && (
                <div className="flex items-end justify-between p-4 text-white" style={{ backgroundColor: q.company.color }}>
                  <div>
                    <p className="text-xs opacity-80">Project total</p>
                    <p className="text-2xl font-bold" data-testid="quote-total">
                      {usd(totals.totalCents)}
                    </p>
                  </div>
                  {totals.depositCents > 0 && (
                    <div className="text-right">
                      <p className="text-xs opacity-80">Balance at completion</p>
                      <p className="font-semibold">{usd(totals.balanceCents)}</p>
                    </div>
                  )}
                </div>
              )}
            </div>
          </section>

          {q.terms && (
            <section aria-labelledby="terms">
              <SectionTitle>
                <span id="terms">Terms and Conditions</span>
              </SectionTitle>
              <div className="max-h-96 overflow-y-auto rounded-lg bg-gray-50 p-4">
                <Text>{q.terms}</Text>
              </div>
            </section>
          )}

          {q.status === "accepted" && handlers && q.flags.allowChanges && (
            <div className="border-t border-gray-200 pt-5">
              <p className="mb-2 text-sm text-gray-600">Need something added or changed? Tell us and we&apos;ll send a change order to approve.</p>
              <button type="button" className="btn-secondary" onClick={() => setDialog("changes")}>
                Ask for an additional change
              </button>
            </div>
          )}
          {open && (q.flags.allowChanges || q.flags.allowReject) && (
            <div className="flex flex-wrap gap-2 border-t border-gray-200 pt-5">
              {q.flags.allowChanges && (
                <button type="button" className="btn-secondary" onClick={() => setDialog("changes")}>
                  Request changes
                </button>
              )}
              {q.flags.allowReject && (
                <button type="button" className="btn-secondary" onClick={() => setDialog("reject")}>
                  Decline proposal
                </button>
              )}
            </div>
          )}
          {preview && <p className="text-sm text-gray-500">This is a preview. The customer sees the Approve button once the proposal is sent.</p>}
        </div>
        {brand && (brand.links.length > 0 || brand.reviewUrl) && (
          <footer className="flex flex-wrap justify-center gap-x-5 gap-y-1 border-t border-gray-200 bg-gray-50 px-5 py-3 text-sm">
            {brand.links.map((l) => (
              <a key={l.href} href={l.href} target="_blank" rel="noreferrer" className="text-brand underline">
                {l.label}
              </a>
            ))}
            {brand.reviewUrl && (
              <a href={brand.reviewUrl} target="_blank" rel="noreferrer" className="text-brand underline">
                Reviews
              </a>
            )}
          </footer>
        )}
      </article>

      {(open || (!q.flags.hideTotal && q.status !== "accepted")) && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-gray-200 bg-white/95 shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur">
          <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3">
            {!q.flags.hideTotal ? (
              <div>
                <p className="text-xs text-gray-500">Project total</p>
                <p className="text-xl font-bold text-gray-900">{usd(totals.totalCents)}</p>
              </div>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-3">
              {!q.flags.hideBottomDeposit && totals.depositCents > 0 && (
                <p className="hidden text-right text-sm sm:block">
                  <span className="block text-xs text-gray-500">Start today for only</span>
                  <span className="font-semibold text-emerald-700">{usd(totals.depositCents)} deposit</span>
                </p>
              )}
              {open && (
                <button type="button" className="rounded-lg bg-emerald-600 px-5 py-3 font-semibold text-white hover:bg-emerald-700" onClick={() => setDialog("approve")}>
                  Approve
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {dialog === "approve" && handlers && (
        <ApproveDialog
          q={q}
          totals={totals}
          packageName={pkg?.name ?? ""}
          onClose={() => setDialog("")}
          onSubmit={(v) => handlers.accept({ ...v, packageId: totals.packageId, optionIds: totals.optionIds })}
        />
      )}
      {dialog === "reject" && handlers && (
        <TextDialog title="Decline proposal" label="Why are you declining? (helps us do better)" submit="Decline proposal" onClose={() => setDialog("")} onSubmit={handlers.reject} />
      )}
      {dialog === "changes" && handlers && (
        <TextDialog
          title={q.status === "accepted" ? "Ask for an additional change" : "Request changes"}
          label="What would you like changed?"
          submit="Send request"
          onClose={() => setDialog("")}
          onSubmit={async (t) => {
            const r = await handlers.changes(t);
            if (!r?.error) setNotice("Thanks! We got your request and will get back to you.");
            return r;
          }}
        />
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between px-4 py-3">
      <dt className="text-gray-600">{label}</dt>
      <dd className="font-semibold text-gray-900">{value}</dd>
    </div>
  );
}

function LineItem({ name, description, right, sub, files, base }: { name: string; description: string; right: string; sub: string; files: ClientFile[]; base: string }) {
  return (
    <li className="rounded-lg border border-gray-200">
      <details open className="group">
        <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-4 py-3">
          <span>
            <span className="font-semibold text-gray-900">{name}</span>
            {sub && <span className="block text-xs text-gray-500">{sub}</span>}
          </span>
          <span className="font-semibold whitespace-nowrap text-gray-900">{right}</span>
        </summary>
        {description && (
          <div className="border-t border-gray-100 px-4 py-3">
            <Text>{description}</Text>
          </div>
        )}
        <LineFileList files={files} base={base} name={name} />
      </details>
    </li>
  );
}

function ApproveDialog({ q, totals, packageName, onClose, onSubmit }: { q: ClientQuote; totals: ReturnType<typeof quoteTotals>; packageName: string; onClose: () => void; onSubmit: (v: { name: string; email: string; termsAccepted: true; esignConsent: true; signature: SignatureValue }) => Result }) {
  const [name, setName] = useState(q.customer.name);
  const [email, setEmail] = useState(q.customer.email);
  const [terms, setTerms] = useState(false);
  const [consent, setConsent] = useState(false);
  const [signature, setSignature] = useState<SignatureValue | null>(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const onSig = useCallback((v: SignatureValue | null) => setSignature(v), []);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!signature) return setError("Please sign in the box");
    if (!terms || !consent) return setError("Please tick both boxes");
    start(async () => {
      const r = await onSubmit({ name, email, termsAccepted: true, esignConsent: true, signature });
      if (r?.error) setError(r.error);
      else onClose();
    });
  };
  return (
    <Modal title="Approve proposal" onClose={onClose} wide>
      <form onSubmit={submit} className="mt-3 space-y-4">
        <div className="rounded-lg bg-gray-50 p-3 text-sm">
          <p>
            Proposal {q.number}
            {packageName ? `, ${packageName} package` : ""}
            {totals.optionIds.length ? `, with ${totals.optionIds.length} add-on${totals.optionIds.length === 1 ? "" : "s"}` : ""}
          </p>
          <p className="mt-1 font-semibold">
            Total {formatCents(totals.totalCents, { cents: true })}
            {totals.depositCents > 0 && `, deposit to start ${formatCents(totals.depositCents, { cents: true })}`}
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            <span className="label">Full name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} autoComplete="name" />
          </label>
          <label>
            <span className="label">Email (for your copy)</span>
            <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} autoComplete="email" />
          </label>
        </div>
        <SignaturePad name={name} onChange={onSig} />
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
          <span>I accept this proposal{q.terms ? " and its Terms and Conditions" : ""}.</span>
        </label>
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5 size-4" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
          <span>I agree to sign electronically, and that my electronic signature is as valid as a signature on paper.</span>
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="rounded-lg bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-700 disabled:opacity-60" disabled={pending}>
            {pending ? "Approving…" : "Approve and sign"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function TextDialog({ title, label, submit, onClose, onSubmit }: { title: string; label: string; submit: string; onClose: () => void; onSubmit: (t: string) => Result }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <Modal title={title} onClose={onClose}>
      <form
        className="mt-3 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await onSubmit(text);
            if (r?.error) setError(r.error);
            else onClose();
          });
        }}
      >
        <label className="block">
          <span className="label">{label}</span>
          <textarea className="input" rows={4} value={text} onChange={(e) => setText(e.target.value)} maxLength={4000} required />
        </label>
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={pending}>
            {pending ? "Sending…" : submit}
          </button>
        </div>
      </form>
    </Modal>
  );
}
