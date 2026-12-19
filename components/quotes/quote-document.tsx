"use client";

// A Bulldog proposal as the customer sees it: pick a package and add-ons, read the scope and terms, approve and sign.
// The office's "Customer view" draws the same thing without the approve buttons.

import { Fragment, useCallback, useEffect, useMemo, useState, useTransition } from "react";
import ReactMarkdown from "react-markdown";
import { SignaturePad, type SignatureValue } from "@/app/p/[token]/signature-pad";
import { Modal } from "@/lib/client/modal";
import { DECLINE_REASONS } from "@/lib/estimate";
import { formatYmd } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { TrustIcon } from "@/components/quotes/trust-icon";
import { IconBuilding, IconCalculator, IconCheckCircle, IconChevron, IconClose, IconDoc, IconDownload, IconInfo, IconList, IconPin, IconStar, IconSwap, IconTag, IconUser } from "@/components/portal/icons";
import { proposalPill } from "@/lib/portal-status";
import { DEFAULT_SECTION_ORDER, documentCategoryLabel, videoEmbedUrl, type ProposalBrand } from "@/lib/company-look";
import { formatPct, includedItems, itemCents, optionalItems, quoteTotals, type ClientFile, type ClientQuote } from "@/lib/quote-math";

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

/** A section heading with its icon tile (DripJobs-style). */
function SectionHead({ id, icon, children, right }: { id?: string; icon: React.ReactNode; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <h2 id={id} className="flex items-center gap-3 text-lg font-semibold text-gray-900">
        <span className="flex size-9 items-center justify-center rounded-lg text-white" style={{ backgroundColor: "var(--portal-navy, #1f2d4d)" }}>
          {icon}
        </span>
        {children}
      </h2>
      {right}
    </div>
  );
}

/** Whole dollars with a small raised $ (package cards). */
function BigPrice({ cents }: { cents: number }) {
  return (
    <span className="inline-flex items-start font-bold text-gray-900">
      <span className="mt-1 text-lg">$</span>
      <span className="text-4xl tracking-tight">{Math.round(cents / 100).toLocaleString("en-US")}</span>
    </span>
  );
}

const dayOf = (ymd: string) => {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${m}/${d}/${y}`;
};

export function QuoteDocument({
  q,
  base,
  handlers,
  preview,
  brand,
  financing,
  above,
  payOnline,
}: {
  q: ClientQuote;
  base: string;
  handlers?: QuoteHandlers;
  preview?: boolean;
  brand?: ProposalBrand;
  /** The financing card, drawn in Your Investment. */
  financing?: React.ReactNode;
  /** Shown above the proposal (the change orders on an approved one, as DripJobs does). */
  above?: React.ReactNode;
  /** Approving goes straight on to paying the deposit online: the button reads "Approve & Pay". */
  payOnline?: boolean;
}) {
  const order = brand?.order ?? DEFAULT_SECTION_ORDER;
  const embed = q.videoUrl ? videoEmbedUrl(q.videoUrl) : null;
  const decided = q.accepted ?? null;
  const [packageId, setPackageId] = useState<string | null>(decided?.packageId ?? q.packages[0]?.id ?? null);
  const [optionIds, setOptionIds] = useState<string[]>(decided?.optionIds ?? []);
  const [dialog, setDialog] = useState<"" | "approve" | "reject" | "changes" | "requests">("");
  const requests = q.changeRequests ?? [];
  const [details, setDetails] = useState<{ name: string; description: string } | null>(null);
  const [notice, setNotice] = useState("");
  const totals = useMemo(() => quoteTotals(q, { packageId, optionIds }), [q, packageId, optionIds]);
  const open = q.status === "sent" && !q.expired && Boolean(handlers);
  // The customer's picks survive a reload or a later visit on this device (kept in the browser, per proposal link).
  const choiceKey = `proposal-choice:${base}`;
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (!open) return;
    let saved: { packageId?: string | null; optionIds?: string[] } | null = null;
    try {
      saved = JSON.parse(localStorage.getItem(choiceKey) ?? "null");
    } catch {}
    const pkgOk = Boolean(saved?.packageId && q.packages.some((p) => p.id === saved!.packageId));
    const opts = Array.isArray(saved?.optionIds) ? saved!.optionIds.filter((id) => q.items.some((i) => i.id === id && i.optional)) : null;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read once after hydration (the server has no localStorage)
    if (pkgOk) setPackageId(saved!.packageId!);
    if (opts) setOptionIds(opts);
    setRestored(true);
  }, [open, choiceKey, q.packages, q.items]);
  useEffect(() => {
    if (!open || !restored) return;
    try {
      localStorage.setItem(choiceKey, JSON.stringify({ packageId, optionIds }));
    } catch {}
  }, [open, restored, choiceKey, packageId, optionIds]);
  const pkg = q.packages.find((p) => p.id === totals.packageId) ?? null;
  const hasPackages = q.packages.length > 0;
  // With packages, each package card lists its own lines; Line Items keeps the lines every package shares.
  const included = includedItems(q.items, totals.packageId).filter((i) => !hasPackages || !i.packageId);
  const optional = optionalItems(q.items, totals.packageId);
  const showLinePrices = !q.flags.quantityOnly;
  const pill = proposalPill(q.status, q.expired, q.jobStatus);
  const approveLabel = payOnline && totals.depositCents > 0 ? "Approve & Pay" : "Approve";
  const zeroTotal = open && totals.totalCents <= 0;
  const canChange = Boolean(handlers) && q.flags.allowChanges && (open || q.status === "accepted");
  const canReject = open && q.flags.allowReject;

  const toggle = (id: string) => setOptionIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const approveButton = (big?: boolean, full?: boolean) => (
    <button
      type="button"
      disabled={zeroTotal}
      className={`flex items-center justify-center gap-2 rounded-lg bg-emerald-500 font-semibold text-white shadow-sm hover:bg-emerald-600 disabled:cursor-not-allowed disabled:opacity-50 ${big ? "px-6 py-3 text-base" : full ? "w-full px-4 py-3 text-base" : "px-4 py-2 text-sm"}`}
      onClick={() => setDialog("approve")}
    >
      <IconCheckCircle className={big ? "size-5" : "size-4"} />
      {approveLabel}
    </button>
  );

  return (
    <div className="pb-28">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {!q.flags.hideTopDeposit && totals.depositCents > 0 && q.status !== "accepted" && q.status !== "rejected" && !q.expired ? (
          <p className="flex w-full items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-semibold text-emerald-700 sm:w-auto">
            <IconTag /> Only {usd(totals.depositCents)} deposit
          </p>
        ) : (
          <span />
        )}
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          {open && <div className="w-full sm:hidden">{approveButton(false, true)}</div>}
          {canChange && (
            <button type="button" className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50" onClick={() => setDialog("changes")}>
              <IconSwap /> Request Changes
            </button>
          )}
          {canReject && (
            <button type="button" className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50" onClick={() => setDialog("reject")}>
              <IconClose className="size-4" /> Reject
            </button>
          )}
          {open && <div className="hidden sm:block">{approveButton()}</div>}
          <a href={`${base}/pdf`} className="flex items-center gap-1.5 rounded-lg border border-gray-300 bg-white px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50">
            <IconDownload /> Download Proposal PDF
          </a>
        </div>
      </div>
      {requests.length > 0 && (
        <div role="region" aria-label="Your change requests" className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <div className="flex items-start gap-3">
            <IconSwap className="mt-0.5 size-5 shrink-0" />
            <div>
              <p className="font-semibold">{REQUEST_NOTE[requests[0]!.status] ?? REQUEST_NOTE.pending}</p>
              <p className="text-sm">
                You sent {requests.length === 1 ? "a change request" : `${requests.length} change requests`}, the last on {shortDate(requests[0]!.at)}.
              </p>
            </div>
          </div>
          <button type="button" className="rounded-lg border border-amber-400 bg-white px-4 py-2 text-sm font-medium hover:bg-amber-100" onClick={() => setDialog("requests")}>
            See Your Change Requests
          </button>
        </div>
      )}
      {zeroTotal && (
        <p role="alert" className="mt-3 flex items-center justify-center gap-1.5 text-sm text-red-600">
          <IconInfo /> This proposal has a $0 total and cannot be approved.
        </p>
      )}

      {notice && (
        <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 font-medium text-emerald-900">
          {notice}
        </p>
      )}
      {q.accepted && (
        <div role="status" className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-900">
          <p className="font-semibold">
            Approved {q.accepted.method === "staff" ? "" : "and signed "}by {q.accepted.signerName} on {new Date(q.accepted.at).toLocaleDateString("en-US", { timeZone: "America/New_York", dateStyle: "long" })}. Thank you!
          </p>
          {totals.depositCents > 0 && <p className="mt-1 text-sm">The deposit to start is {usd(totals.depositCents)}.</p>}
          {q.company.payInstructions && <p className="mt-1 text-sm">{q.company.payInstructions}</p>}
        </div>
      )}
      {q.rejected && (
        <p role="status" className="mt-4 rounded-lg bg-gray-100 p-3 text-gray-800">
          You declined this proposal{q.rejected.reason ? `: "${q.rejected.reason}"` : ""}. Contact us any time if you change your mind.
        </p>
      )}
      {q.status === "archived" && <p className="mt-4 rounded-lg bg-gray-100 p-3 text-gray-800">This proposal is no longer active. Please contact us for a current one.</p>}
      {q.expired && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-amber-900">This proposal expired on {formatYmd(q.expiresOn)}. Please contact us for an updated one.</p>}

      {above && <div className="mt-4 space-y-5">{above}</div>}

      <article aria-label={`Proposal ${q.number}`} className="mt-4 overflow-hidden rounded-2xl bg-white shadow-sm ring-1 ring-black/5">
        <header className="relative overflow-hidden px-5 py-5 text-white sm:px-6" style={{ backgroundColor: q.company.color }}>
          <span aria-hidden className="pointer-events-none absolute -top-16 -right-16 size-56 rounded-full bg-white/[0.06]" />
          <div className="relative flex flex-wrap items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              {brand?.logo && (
                <span className="flex size-14 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-sm">
                  {/* eslint-disable-next-line @next/next/no-img-element -- the company's logo */}
                  <img src={brand.logo} alt="" className="max-h-full max-w-full object-contain" />
                </span>
              )}
              <p className="text-xl font-semibold">{q.company.name}</p>
            </div>
            <div className="sm:text-right">
              {/* Phones: "Proposal" with the pill beside it (DripJobs); wider: the pill above, on the right. */}
              <div className="flex items-center gap-3 sm:flex-col-reverse sm:items-end sm:gap-1">
                <h1 className="text-3xl font-bold sm:text-4xl">Proposal</h1>
                <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide uppercase ${pill.solid}`}>
                  <span className="size-1.5 rounded-full bg-current" aria-hidden />
                  {pill.label}
                </span>
              </div>
              <p className="mt-0.5 text-sm text-white/80">{q.title}</p>
            </div>
          </div>
          <dl className="relative mt-4 grid grid-cols-2 gap-3 border-t border-white/20 pt-4 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-[11px] tracking-wide text-white/70 uppercase">Proposal #</dt>
              <dd className="text-base font-semibold">{q.number}</dd>
            </div>
            <div>
              <dt className="text-[11px] tracking-wide text-white/70 uppercase">Date</dt>
              <dd className="text-base font-semibold">{dayOf(q.date)}</dd>
            </div>
            <div>
              <dt className="text-[11px] tracking-wide text-white/70 uppercase">{q.expiresOn && q.status === "sent" ? "Valid until" : "Status"}</dt>
              <dd className="text-base font-semibold uppercase">{q.expiresOn && q.status === "sent" ? dayOf(q.expiresOn) : pill.label}</dd>
            </div>
          </dl>
        </header>
        <div className="grid gap-4 border-b border-gray-200 bg-gray-50 px-5 py-4 text-sm sm:grid-cols-3 sm:px-6">
          <Contact icon={<IconUser />} label="Prepared for">
            <p className="text-base font-semibold text-gray-900">{q.customer.name}</p>
            {q.customer.email && <p className="text-gray-500">{q.customer.email}</p>}
            {q.customer.phone && <p className="text-gray-500">{formatPhone(q.customer.phone)}</p>}
          </Contact>
          <Contact icon={<IconPin />} label="Project location">
            <p className="text-base font-semibold text-gray-900">{q.address || "—"}</p>
          </Contact>
          <Contact icon={<IconBuilding />} label="Company">
            <p className="text-base font-semibold text-gray-900">{q.company.name}</p>
            {q.company.address && <p className="whitespace-pre-line text-gray-500">{q.company.address}</p>}
            {q.company.phone && <p className="text-gray-500">{formatPhone(q.company.phone)}</p>}
          </Contact>
        </div>
        {brand?.hero && (
          <div className="p-4 sm:p-5">
            {/* eslint-disable-next-line @next/next/no-img-element -- the company's own banner picture */}
            <img src={brand.hero} alt="" className="h-48 w-full rounded-xl object-cover sm:h-72" />
          </div>
        )}
      </article>

      <div className="mt-6 space-y-8">
        {order.map((key) => {
          switch (key) {
            case "note":
              return q.clientNote ? (
                <section key={key} aria-label="Note" className="rounded-2xl bg-white p-5 shadow-sm">
                  <Text>{q.clientNote}</Text>
                </section>
              ) : null;
            case "trust":
              return brand?.trust ? (
                <section key={key} aria-label="Why choose us" className="grid gap-3 sm:grid-cols-3">
                  {brand.trust.map((t) => (
                    <div key={t.title} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                      <span className="flex size-9 items-center justify-center rounded-full bg-emerald-100 text-emerald-600">
                        <TrustIcon name={t.icon} />
                      </span>
                      <p className="mt-3 font-semibold text-gray-900">{t.title}</p>
                      <p className="mt-1 text-sm text-gray-600">{t.description}</p>
                    </div>
                  ))}
                </section>
              ) : null;
            case "about":
              return brand?.about || brand?.proof ? (
                <section key={key} aria-label={brand.about?.heading ?? "About us"} className="space-y-4">
                  {brand.about && (
                    <div className="grid items-start gap-4 rounded-2xl bg-white p-5 shadow-sm sm:grid-cols-[1fr_16rem]">
                      <div>
                        <h2 className="mb-2 text-lg font-semibold text-gray-900">{brand.about.heading}</h2>
                        <Text>{brand.about.body}</Text>
                      </div>
                      {brand.aboutPhoto && (
                        // eslint-disable-next-line @next/next/no-img-element -- the company's own picture
                        <img src={brand.aboutPhoto} alt="" className="w-full rounded-lg object-cover" />
                      )}
                    </div>
                  )}
                  {brand.proof && (
                    <dl className="grid grid-cols-3 gap-2 rounded-2xl p-4 text-center text-white" style={{ backgroundColor: q.company.color }}>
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
              return hasPackages ? (
                <section key={key} aria-labelledby="pk">
                  <div className="mb-5 text-center">
                    <h2 id="pk" className="text-2xl font-semibold text-gray-900">
                      {q.accepted ? "Your Package" : "Select Your Package"}
                    </h2>
                    {!q.accepted && <p className="mt-1 text-sm text-gray-500">(Optional) Choose a package that best fits your needs</p>}
                  </div>
                  <div role="radiogroup" aria-label="Packages" className={`grid gap-4 ${q.packages.length === 1 ? "mx-auto max-w-sm" : q.packages.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-2 lg:grid-cols-3"}`}>
                    {q.packages.map((p) => {
                      const t = quoteTotals(q, { packageId: p.id, optionIds });
                      const chosen = p.id === totals.packageId;
                      const lines = q.items.filter((i) => i.packageId === p.id && !i.optional);
                      const closed = Boolean(q.accepted) || !open;
                      return (
                        <div key={p.id} className={`flex flex-col overflow-hidden rounded-2xl border-2 bg-white shadow-sm transition ${chosen ? "border-emerald-500" : "border-gray-200"}`}>
                          <button
                            type="button"
                            role="radio"
                            aria-checked={chosen}
                            aria-label={`${p.name}${p.recommended ? " (recommended)" : ""}${q.flags.hideTotal ? "" : `, ${usd(t.totalCents)}`}`}
                            disabled={closed && !chosen}
                            onClick={() => !closed && setPackageId(p.id)}
                            className={`relative px-5 pt-6 pb-5 text-center ${chosen ? "bg-emerald-50" : "bg-gray-50"} ${closed ? "cursor-default" : "cursor-pointer"}`}
                          >
                            <span aria-hidden className={`absolute top-3 left-3 flex size-5 items-center justify-center rounded-full border-2 ${chosen ? "border-emerald-500 bg-white" : "border-gray-300 bg-white"}`}>
                              {chosen && <span className="size-2.5 rounded-full bg-emerald-500" />}
                            </span>
                            {p.recommended && (
                              <span className="absolute top-3 right-3 flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-0.5 text-xs font-semibold text-amber-950">
                                <IconStar className="size-3.5" /> Recommended
                              </span>
                            )}
                            <span className="block text-xl font-semibold text-gray-900">{p.name}</span>
                            {!q.flags.hideTotal && (
                              <span className="mt-3 block">
                                <BigPrice cents={t.totalCents} />
                              </span>
                            )}
                            {p.description && <span className="mt-2 block text-sm text-gray-600">{p.description}</span>}
                          </button>
                          <ul className="flex-1 divide-y divide-gray-100 border-t border-gray-100 px-5 py-2">
                            {lines.map((i) => (
                              <li key={i.id} className="flex items-start justify-between gap-3 py-2.5 text-sm">
                                <span>
                                  <span className="block text-gray-800">{i.name}</span>
                                  {i.description && (
                                    <button type="button" className="text-xs font-medium text-violet-600 hover:underline" onClick={() => setDetails({ name: i.name, description: i.description })}>
                                      View details
                                    </button>
                                  )}
                                </span>
                                {!i.textOnly && showLinePrices && <span className="shrink-0 font-medium whitespace-nowrap text-gray-900">{usd(itemCents(i))}</span>}
                              </li>
                            ))}
                            {p.priceCents !== null && lines.length === 0 && showLinePrices && (
                              <li className="flex justify-between py-2.5 text-sm">
                                <span className="text-gray-800">{p.name} package price</span>
                                <span className="font-medium text-gray-900">{usd(p.priceCents)}</span>
                              </li>
                            )}
                          </ul>
                          <div className="px-5 pb-5">
                            {chosen ? (
                              <span className="block rounded-lg bg-emerald-500 py-2.5 text-center text-sm font-semibold text-white">Selected</span>
                            ) : closed ? (
                              <span className="block rounded-lg bg-gray-100 py-2.5 text-center text-sm font-medium text-gray-400">Selection Closed</span>
                            ) : (
                              <button type="button" onClick={() => setPackageId(p.id)} className="block w-full rounded-lg border border-emerald-500 py-2.5 text-center text-sm font-semibold text-emerald-600 hover:bg-emerald-50">
                                Select Package
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null;
            case "lines":
              return (
                <Fragment key={key}>
                  {included.length > 0 && <LineItems items={included} showLinePrices={showLinePrices} base={base} />}
                  {optional.length > 0 && (
                    <section aria-labelledby="opt">
                      <h2 id="opt" className="mb-3 flex items-center gap-2 text-sm font-semibold text-gray-800">
                        <span aria-hidden className="flex size-5 items-center justify-center rounded-full border border-orange-400 text-orange-500">+</span>
                        Optional Add-ons <span className="font-normal text-gray-400">‐ Customize your project</span>
                      </h2>
                      <ul className="space-y-3">
                        {optional.map((i) => {
                          const on = optionIds.includes(i.id);
                          return (
                            <li key={i.id} className={`overflow-hidden rounded-xl border-2 border-dashed ${on ? "border-emerald-400 bg-white" : "border-orange-300 bg-white"}`}>
                              <label className={`flex items-center gap-2 px-4 py-1.5 text-xs font-semibold ${on ? "bg-emerald-50 text-emerald-700" : "bg-orange-50 text-orange-600"} ${q.accepted ? "" : "cursor-pointer"}`}>
                                <input type="checkbox" className="size-4 accent-emerald-600" checked={on} disabled={Boolean(q.accepted) || !open} onChange={() => toggle(i.id)} aria-label={`Add ${i.name}`} />
                                {on ? "Included" : "Not included"}
                              </label>
                              <div className="flex items-start justify-between gap-3 px-4 py-3">
                                <span className="min-w-0">
                                  <span className="font-semibold text-gray-900">{i.name}</span>
                                  {i.description && (
                                    <span className="mt-1 block">
                                      <Text>{i.description}</Text>
                                    </span>
                                  )}
                                </span>
                                <span className="shrink-0 text-right">
                                  <span className="block text-xs text-gray-500">Item Total</span>
                                  <span className="text-lg font-semibold text-gray-900">{usd(itemCents(i))}</span>
                                </span>
                              </div>
                              <LineFileList files={i.files} base={base} name={i.name} />
                            </li>
                          );
                        })}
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
                      <SectionHead icon={<IconDoc />}>{s.title}</SectionHead>
                      <div className="rounded-xl bg-white p-5 shadow-sm">
                        <Text>{s.body}</Text>
                      </div>
                    </section>
                  ))}
                </Fragment>
              );
            case "media":
              return q.files.length > 0 ? (
                <section key={key} aria-labelledby="files">
                  <SectionHead id="files" icon={<IconDoc />}>
                    Attachments
                  </SectionHead>
                  <ul className="flex flex-wrap gap-3">
                    {q.files.map((f) => (
                      <li key={f.id}>
                        <a href={`${base}/files/${f.id}`} target="_blank" rel="noreferrer" className="block rounded-xl border border-gray-200 bg-white p-2 text-sm text-brand shadow-sm hover:bg-gray-50">
                          {f.contentType.startsWith("image/") ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={`${base}/files/${f.id}`} alt={f.name} className="h-28 w-40 rounded-lg object-cover" />
                          ) : (
                            <span className="block px-2 py-6">{f.name}</span>
                          )}
                        </a>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null;
            case "video":
              return embed ? (
                <section key={key} aria-labelledby="vid">
                  <SectionHead id="vid" icon={<IconDoc />}>
                    Video
                  </SectionHead>
                  <div className="aspect-video overflow-hidden rounded-xl bg-black">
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
                  <SectionHead id="docs" icon={<IconDoc />}>
                    Company Documents
                  </SectionHead>
                  <ul className="grid gap-2 sm:grid-cols-2">
                    {brand.documents.map((d) => (
                      <li key={d.id}>
                        <a href={d.href} target="_blank" rel="noreferrer" className="flex justify-between gap-2 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm shadow-sm hover:bg-gray-50">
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

        <section aria-labelledby="inv" className="-mx-3 bg-gray-50 px-3 py-5 sm:mx-0 sm:rounded-2xl sm:px-5">
          <SectionHead id="inv" icon={<IconCalculator />}>
            Your Investment
          </SectionHead>
          <div className={`grid gap-4 ${financing ? "md:grid-cols-[2fr_3fr]" : ""}`}>
            {financing}
            <div className="flex flex-col overflow-hidden rounded-xl border border-gray-200 bg-white">
              <dl className="flex-1 divide-y divide-gray-100 px-4 text-sm">
                <Row label={pkg ? `${pkg.name} Package` : "Line Items"} value={usd(totals.subtotalCents)} />
                {totals.discountCents > 0 && <Row label={`${q.discountLabel || "Discount"}${q.discountBps ? ` (${formatPct(q.discountBps)})` : ""}`} value={`(${usd(totals.discountCents)})`} />}
                <Row label={q.taxRateBps ? `Tax (${formatPct(q.taxRateBps)})` : "Tax"} value={usd(totals.taxCents)} />
                {totals.depositCents > 0 && (
                  <div className="-mx-1 my-2 flex justify-between rounded-lg bg-blue-50 px-3 py-2.5 font-semibold text-blue-700">
                    <dt>Deposit to Start</dt>
                    <dd className="tabular-nums">{usd(totals.depositCents)}</dd>
                  </div>
                )}
                {q.flags.showSchedule && totals.schedule.slice(1).map((s) => <Row key={s.label} label={`${s.label}${q.flags.showSchedulePct ? ` (${formatPct(s.percentBps)})` : ""}`} value={usd(s.cents)} />)}
              </dl>
              {!q.flags.hideTotal && (
                <div className="flex items-end justify-between px-4 py-4 text-white" style={{ backgroundColor: q.company.color }}>
                  <div>
                    <p className="text-xs text-white/75">Project Total</p>
                    <p className="text-3xl font-bold tabular-nums" data-testid="quote-total">
                      {usd(totals.totalCents)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-white/75">Balance at Completion</p>
                    <p className="text-lg font-semibold tabular-nums">{usd(totals.balanceCents)}</p>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>

        {q.terms && (
          <section aria-labelledby="terms">
            <SectionHead id="terms" icon={<IconDoc />}>
              Terms and Conditions
            </SectionHead>
            <div className="max-h-96 overflow-y-auto rounded-xl bg-white p-5 shadow-sm">
              <Text>{q.terms}</Text>
            </div>
          </section>
        )}

        {q.accepted && (
          <section aria-label="Customer signature" className="space-y-4">
            <div className="rounded-xl bg-white p-5 shadow-sm">
              <p className="text-xs font-semibold tracking-wide text-gray-500 uppercase">Customer Signature</p>
              <div className="mt-2 flex items-end justify-between gap-3">
                {q.accepted.hasImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={`${base}/signature`} alt={`Signature of ${q.accepted.signerName}`} className="h-24 w-auto max-w-[60%] object-contain" />
                ) : (
                  <p className="text-lg font-semibold text-gray-900">{q.accepted.signerName}</p>
                )}
                <p className="text-sm text-gray-500">Signed on {new Date(q.accepted.at).toLocaleDateString("en-US", { timeZone: "America/New_York" })}</p>
              </div>
            </div>
            <a href={`${base}/pdf`} className="flex items-center justify-center gap-1.5 rounded-xl border border-gray-200 bg-white py-3 text-sm font-medium text-gray-700 shadow-sm hover:bg-gray-50">
              <IconDownload /> Download Signed Proposal PDF
            </a>
          </section>
        )}

        {brand && (brand.links.length > 0 || brand.reviewUrl) && (
          <footer className="flex flex-wrap justify-center gap-x-5 gap-y-1 text-sm">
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
        {preview && <p className="text-sm text-gray-500">This is a preview. The customer sees the Approve button once the proposal is sent.</p>}
      </div>

      {(open || (!q.flags.hideTotal && q.status !== "accepted")) && (
        <div className={`${preview ? "sticky -mx-4 rounded-t-xl sm:mx-0" : "fixed inset-x-0"} bottom-0 z-30 border-t border-gray-200 bg-white shadow-[0_-6px_16px_rgba(0,0,0,0.08)]`}>
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
            {!q.flags.hideTotal ? (
              <div>
                <p className="text-xs text-gray-500">Project Total</p>
                <p className="text-2xl font-bold text-gray-900 tabular-nums">{usd(totals.totalCents)}</p>
              </div>
            ) : (
              <span />
            )}
            <div className="flex items-center gap-4">
              {!q.flags.hideBottomDeposit && totals.depositCents > 0 && (
                <p className="hidden text-right text-sm sm:block">
                  <span className="block text-xs text-gray-500">Start today for only</span>
                  <span className="text-base font-bold text-emerald-600">{usd(totals.depositCents)} deposit</span>
                </p>
              )}
              {open && approveButton(true)}
            </div>
          </div>
        </div>
      )}

      {details && (
        <Modal title={details.name} onClose={() => setDetails(null)} wide>
          <div className="mt-3">
            <Text>{details.description}</Text>
          </div>
        </Modal>
      )}
      {dialog === "approve" && handlers && (
        <ApproveDialog
          q={q}
          totals={totals}
          packageName={pkg?.name ?? ""}
          submitLabel={approveLabel === "Approve & Pay" ? "Approve, sign and pay deposit" : "Approve and sign"}
          onClose={() => setDialog("")}
          onSubmit={(v) => handlers.accept({ ...v, packageId: totals.packageId, optionIds: totals.optionIds })}
        />
      )}
      {dialog === "reject" && handlers && (
        <RejectDialog onClose={() => setDialog("")} onSubmit={handlers.reject} />
      )}
      {dialog === "requests" && (
        <Modal title="Your Change Requests" onClose={() => setDialog("")} wide>
          <ul className="mt-3 space-y-3">
            {requests.map((r) => (
              <li key={r.id} className="rounded-lg border border-gray-200 p-3 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold tracking-wide uppercase ${REQUEST_PILL[r.status] ?? REQUEST_PILL.pending}`}>{r.status}</span>
                  <span className="text-xs text-gray-500">{shortDate(r.at)}</span>
                </div>
                <p className="mt-2 whitespace-pre-line text-gray-900">{r.request}</p>
                {r.reply && <p className="mt-2 rounded-md bg-emerald-50 p-2 text-emerald-900">{r.reply}</p>}
              </li>
            ))}
          </ul>
          {canChange && (
            <button type="button" className="mt-4 w-full rounded-lg bg-gray-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-gray-800" onClick={() => setDialog("changes")}>
              Create Additional Change Request
            </button>
          )}
          <button type="button" className="mt-2 w-full rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50" onClick={() => setDialog("")}>
            Close
          </button>
        </Modal>
      )}
      {dialog === "changes" && handlers && (
        <TextDialog
          title={q.status === "accepted" ? "Request a change order" : "Request changes"}
          label="What would you like changed?"
          submit={requests.length > 0 ? "Send Additional Change Request" : "Send Change Request"}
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

const REQUEST_NOTE: Record<string, string> = {
  pending: "Change request sent. We'll get back to you soon.",
  confirmed: "We're working on your change request.",
  resolved: "Your change request has been resolved.",
};
const REQUEST_PILL: Record<string, string> = { pending: "bg-amber-100 text-amber-800", confirmed: "bg-blue-100 text-blue-800", resolved: "bg-emerald-100 text-emerald-800" };
const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "numeric", day: "numeric", year: "numeric" });

function Contact({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-500 shadow-sm">{icon}</span>
      <div className="min-w-0">
        <p className="text-[11px] font-medium tracking-wide text-gray-500 uppercase">{label}</p>
        {children}
      </div>
    </div>
  );
}

/** Line Items: one card per line, the scope underneath; the whole list folds away ("Tap to collapse"). */
function LineItems({ items, showLinePrices, base }: { items: ClientQuote["items"]; showLinePrices: boolean; base: string }) {
  const [shown, setShown] = useState(true);
  return (
    <section aria-labelledby="li">
      <SectionHead
        id="li"
        icon={<IconList />}
        right={
          <button type="button" aria-expanded={shown} onClick={() => setShown(!shown)} className="text-xs text-gray-500 hover:text-gray-700">
            {shown ? "Tap to collapse" : "Tap to expand"}
          </button>
        }
      >
        Line Items
      </SectionHead>
      {shown && (
        <ul className="space-y-3">
          {items.map((i) => (
            <LineItem key={i.id} name={i.name} description={i.description} right={i.textOnly || !showLinePrices ? (i.qty !== 1 && !i.textOnly ? `${i.qty} ${i.unit}` : "") : usd(itemCents(i))} sub={!i.textOnly && i.qty !== 1 && showLinePrices ? `${i.qty} ${i.unit} × ${usd(i.unitCents)}` : ""} files={i.files} base={base} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between py-3">
      <dt className="text-gray-600">{label}</dt>
      <dd className="font-semibold text-gray-900 tabular-nums">{value}</dd>
    </div>
  );
}

function LineItem({ name, description, right, sub, files, base }: { name: string; description: string; right: string; sub: string; files: ClientFile[]; base: string }) {
  return (
    <li className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <details open className="group">
        <summary className="flex cursor-pointer list-none items-start justify-between gap-3 px-4 py-3">
          <span>
            <span className="font-semibold text-gray-900">{name}</span>
            {sub && <span className="block text-xs text-gray-500">{sub}</span>}
          </span>
          <span className="flex items-center gap-2 font-semibold whitespace-nowrap text-gray-900">
            {right}
            <IconChevron className="size-4 text-gray-400 transition group-open:rotate-180" />
          </span>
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

function ApproveDialog({ q, totals, packageName, submitLabel = "Approve and sign", onClose, onSubmit }: { q: ClientQuote; totals: ReturnType<typeof quoteTotals>; packageName: string; submitLabel?: string; onClose: () => void; onSubmit: (v: { name: string; email: string; termsAccepted: true; esignConsent: true; signature: SignatureValue }) => Result }) {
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
            {pending ? "Approving…" : submitLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/** DripJobs' Reject: the customer picks a reason and may add a comment. */
function RejectDialog({ onClose, onSubmit }: { onClose: () => void; onSubmit: (t: string) => Result }) {
  const [reason, setReason] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  return (
    <Modal title="Reject proposal" onClose={onClose}>
      <form
        className="mt-3 space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          start(async () => {
            const r = await onSubmit(comment.trim() ? `${reason}: ${comment.trim()}` : reason);
            if (r?.error) setError(r.error);
            else onClose();
          });
        }}
      >
        <label className="block">
          <span className="label">Reason</span>
          <select className="input" value={reason} onChange={(e) => setReason(e.target.value)} required>
            <option value="">Choose a reason</option>
            {DECLINE_REASONS.map((x) => (
              <option key={x}>{x}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="label">Comments (optional)</span>
          <textarea className="input" rows={3} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1900} required={reason === "Other"} />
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
          <button className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-red-700 disabled:opacity-50" disabled={pending}>
            Reject Proposal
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
