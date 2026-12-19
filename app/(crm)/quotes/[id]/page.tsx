import { PayOptionsForm } from "@/components/payments/payment-settings";
import { payOptionsOf, paymentSettingsOf } from "@/lib/payment-options";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import * as I from "@/components/ui/icons";
import { ActionButton } from "@/components/ui/action-button";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import { companyScope } from "@/lib/company-scope";
import { SendPanel as MessagePanel } from "@/components/messages/send-panel";
import { DEAL_STAGE_LABEL } from "@/lib/deal-stages";
import { formatDateTime, formatYmd, initials, timeAgo } from "@/lib/format";
import { formatCents } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import { QUOTE_STATUS_LABEL, QUOTE_STATUS_TONE, formatPct, itemCents, optionalItems, quoteTotals } from "@/lib/quote-math";
import { NotFoundError } from "@/lib/services/actor";
import { ChangeRequestList } from "./change-requests";
import { changeRequestsFor, waitingChangeRequests, countersigners, quoteAddressChoices, getQuote, listCatalog, listSectionTemplates, quoteActivity } from "@/lib/services/quotes";
import { changeOrdersForQuote } from "@/lib/services/change-orders";
import { discountValue, listDiscounts } from "@/lib/services/discounts";
import { CHANGE_ORDER_STATUS_LABEL, CHANGE_ORDER_STATUS_TONE } from "@/lib/quote-math";
import * as A from "../../quote-actions";
import * as CO from "../../change-order-actions";
import { LineFiles, SortLines, SortableRow } from "./line-rows";
import { RequestCard } from "../../sales/request-card";
import { dealRequest } from "@/lib/services/booking-forms";
import { AddMultipleDialog, ItemDialog, SendButtons, SettingsForm, StaffApprove, type ItemValue } from "./builder-parts";
import { ITEM_KINDS, measurementsOf, measurementsText } from "@/lib/quote-math";

export const metadata: Metadata = { title: "Proposal" };

const TABS = [
  { key: "settings", label: "Settings" },
  { key: "sections", label: "Custom sections" },
  { key: "notes", label: "Notes" },
  { key: "attachments", label: "Attachments" },
  { key: "booking", label: "Booking form" },
  { key: "activity", label: "Activity log" },
] as const;
type Tab = (typeof TABS)[number]["key"];
const usd = (c: number) => formatCents(c, { cents: true });
const blank: ItemValue = { name: "", description: "", qty: 1, unit: "ea", unitCents: 0, taxable: true, optional: false, textOnly: false, packageId: null };

export default async function QuotePage({ params, searchParams }: PageProps<"/quotes/[id]">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/pipeline");
  const { id } = await params;
  const sp = await searchParams;
  const tab: Tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as Tab) : "settings";
  const q = await getQuote(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const [catalog, sectionTemplates, log, changeOrders, savedDiscounts, people, addresses, requests, booking, waiting] = await Promise.all([
    listCatalog(user, q.companyId),
    tab === "sections" ? listSectionTemplates(user, q.companyId) : [],
    tab === "activity" ? quoteActivity(user, id) : [],
    q.status === "accepted" ? changeOrdersForQuote(user, id) : [],
    listDiscounts(user, q.companyId),
    tab === "settings" ? countersigners(user, q.companyId) : [],
    quoteAddressChoices(user, id),
    q.status === "accepted" ? changeRequestsFor(user, id) : [],
    tab === "booking" && q.job.deal ? dealRequest(q.job.deal.id) : null,
    q.status === "sent" ? waitingChangeRequests(user, id) : [],
  ]);
  const write = A.writeItemAction.bind(null, q.companyId);
  const declined = q.status === "accepted" ? q.items.filter((i) => i.optional && !i.textOnly && !q.acceptedOptionIds.includes(i.id) && (i.packageId === null || i.packageId === q.acceptedPackageId)) : [];
  const acceptedCos = changeOrders.filter((x) => x.status === "accepted").reduce((sum, x) => sum + (x.acceptedTotalCents ?? 0), 0);
  const c = q.job.customer;
  const p = q.site;
  const address = p ? [p.street, p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
  const ro = !q.editable;
  const pkgs = q.packages.map((x) => ({ id: x.id, name: x.name }));
  const cat = catalog.map((x) => ({ id: x.id, name: x.name, description: x.description, unit: x.unit, unitCents: x.unitCents, taxable: x.taxable, kind: x.kind, category: x.category, sku: x.sku }));
  const addrText = (a: { street: string; unit: string | null; city: string; state: string; zip: string | null }) => [[a.street, a.unit].filter(Boolean).join(" "), a.city, [a.state, a.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
  const status = q.expired ? "Expired" : QUOTE_STATUS_LABEL[q.status];
  const optional = optionalItems(q.items, null).concat(q.items.filter((i) => i.optional && i.packageId));

  return (
    <div className="w-full max-w-6xl space-y-6 p-4 sm:p-6">
      <nav aria-label="Breadcrumb" className="text-sm text-gray-500">
        <Link href="/quotes" className="text-brand hover:underline">
          Proposals
        </Link>
        {" › "}
        {q.number}
      </nav>

      <section aria-label="Proposal header" className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand text-lg font-semibold text-white">{initials(c?.name ?? "?")}</span>
            <div className="space-y-1 text-sm">
              {c && (
                <Link href={`/customers/${c.id}`} className="text-base font-semibold text-brand hover:underline">
                  {c.name}
                </Link>
              )}
              {address && (
                <p className="flex items-center gap-1.5 text-gray-700">
                  <I.MapPinIcon className="size-4 text-gray-400" /> {address}
                </p>
              )}
              {c?.email && (
                <a href={`mailto:${c.email}`} className="flex items-center gap-1.5 text-brand hover:underline">
                  <I.MailIcon className="size-4 text-gray-400" /> {c.email}
                </a>
              )}
              {c?.phone && (
                <a href={`tel:${c.phone}`} className="flex items-center gap-1.5 text-gray-700">
                  <I.Phone className="size-4 text-gray-400" /> {formatPhone(c.phone)}
                </a>
              )}
            </div>
          </div>
          <div className="text-right">
            <h1 className="text-3xl font-semibold tracking-tight">Proposal {q.number}</h1>
            <p className="text-sm text-gray-600">{q.displayName || q.job.title}</p>
            <div className="mt-2 flex items-center justify-end gap-2">
              <Badge label={status} tone={q.expired ? "bg-amber-100 text-amber-800" : QUOTE_STATUS_TONE[q.status]} />
              <a href={`/quotes/${id}/pdf`} className="btn-secondary px-2 py-1 text-xs" aria-label="Download proposal PDF">
                PDF
              </a>
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          {q.job.deal && (
            <Link href={`/sales/${q.job.deal.id}`} className="btn-secondary">
              View deal
            </Link>
          )}
          <Link href={`/jobs/${q.jobId}`} className="btn-secondary">
            Job {q.job.number}
          </Link>
          <Link href={`/quotes/${id}/preview`} className="btn-secondary">
            Customer view
          </Link>
          {!ro && (
            <FormDialog button="Project address" title="Project address for this proposal" action={A.quoteAddressAction.bind(null, id)}>
              <label className="block">
                <span className="label">Use one of the customer&apos;s addresses</span>
                <select name="propertyId" className="input" defaultValue={q.propertyId ?? q.job.propertyId ?? ""}>
                  {!q.job.propertyId && <option value="">No address</option>}
                  {addresses.map((a) => (
                    <option key={a.id} value={a.id}>
                      {addrText(a)}
                      {a.id === q.job.propertyId ? " (the job's address)" : ""}
                    </option>
                  ))}
                </select>
              </label>
              <fieldset className="mt-4 grid gap-3 sm:grid-cols-6">
                <legend className="label sm:col-span-6">Or type a new address (it is added to the customer)</legend>
                <input name="street" className="input sm:col-span-4" placeholder="Street" aria-label="New street" maxLength={200} />
                <input name="unit" className="input sm:col-span-2" placeholder="Unit" aria-label="New unit" maxLength={50} />
                <input name="city" className="input sm:col-span-3" placeholder="City" aria-label="New city" maxLength={100} />
                <input name="state" className="input sm:col-span-1" placeholder="OH" aria-label="New state" maxLength={30} />
                <input name="zip" className="input sm:col-span-2" placeholder="ZIP" aria-label="New ZIP" maxLength={20} />
              </fieldset>
            </FormDialog>
          )}
          <FormDialog button="Edit details" title="Proposal details" action={A.quoteMetaAction.bind(null, id)}>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="sm:col-span-2">
                <span className="label">Display name (shown to the customer)</span>
                <input name="displayName" className="input" defaultValue={q.displayName} placeholder={q.job.title} maxLength={200} />
              </label>
              <label>
                <span className="label">Expires on</span>
                <input name="expiresOn" type="date" className="input" defaultValue={q.expiresOn ?? ""} />
              </label>
              <label>
                <span className="label">Salesperson</span>
                <input name="salesperson" className="input" defaultValue={q.salesperson} maxLength={200} />
              </label>
            </div>
          </FormDialog>
        </div>
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 border-t border-gray-200 pt-4 text-xs">
          <Meta label="Created" value={formatYmd(q.createdAt.toISOString().slice(0, 10), new Date(0))} />
          <Meta label="Exp. date" value={q.expiresOn ? formatYmd(q.expiresOn, new Date(0)) : "Not set"} />
          <Meta label="Salesperson" value={q.salesperson || "—"} />
          <Meta label="Sent" value={q.sentAt ? formatDateTime(q.sentAt) : "Not yet"} />
          <Meta label="Viewed" value={q.firstViewedAt ? `${q.viewCount} time${q.viewCount === 1 ? "" : "s"}, last ${timeAgo(q.lastViewedAt!)}` : "Not yet"} />
          {q.job.deal && <Meta label="Deal stage" value={DEAL_STAGE_LABEL[q.job.deal.stage]} />}
        </dl>
        {q.status === "accepted" && (
          <p role="status" className="mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">
            Approved by {q.signerName} on {formatDateTime(q.acceptedAt!)} for {usd(q.acceptedTotalCents ?? q.totals.totalCents)}
            {q.signatureMethod === "staff" ? ` (${q.typedSignature})` : q.signatureMethod === "dripjobs" ? " (signed in DripJobs)" : " with an electronic signature"}. {q.signatureMethod !== "staff" && q.signerIp ? `IP ${q.signerIp}.` : ""}
          </p>
        )}
        {q.status === "accepted" && q.countersign && (
          <div className="mt-3 flex flex-wrap items-center gap-3 rounded-md bg-gray-50 p-3 text-sm">
            {q.countersignedAt ? (
              <span>
                Countersigned by {q.countersignName} on {formatDateTime(q.countersignedAt)}.
              </span>
            ) : (
              <>
                <span>Waiting for {q.countersignUserId ? q.countersignName : "the office"} to countersign.</span>
                {(!q.countersignUserId || q.countersignUserId === user.id) && (
                  <ActionButton className="btn-primary" ask="Countersign this proposal with your name and today's date?" action={A.countersignQuoteAction.bind(null, id)}>
                    Countersign
                  </ActionButton>
                )}
              </>
            )}
          </div>
        )}
        {q.status === "rejected" && (
          <p role="status" className="mt-4 rounded-md bg-red-50 p-3 text-sm text-red-900">
            Declined by the customer on {formatDateTime(q.rejectedAt!)}: {q.rejectReason}
          </p>
        )}
      </section>

      {(sp.answered === "confirm" || sp.answered === "resolve") && (
        <p role="status" className={`rounded-lg border p-3 text-sm ${sp.mailed === "1" ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-amber-400 bg-amber-50 text-amber-950"}`}>
          Change request {sp.answered === "confirm" ? "confirmed" : "resolved"}.{" "}
          {sp.mailed === "1" ? (
            "The customer was emailed."
          ) : (
            <>
              The customer was <strong>not</strong> emailed; they see it on the proposal. <Link href={`/quotes/${id}?tab=activity`} className="underline">The activity log says why.</Link>
            </>
          )}
        </p>
      )}

      {q.status === "sent" && waiting.length > 0 && (
        <section aria-label="Changes requested" className="space-y-3 border border-amber-400 bg-amber-50 p-5 text-sm text-amber-950">
          <h2 className="text-xl font-semibold">Changes requested</h2>
          <ChangeRequestList quoteId={id} requests={waiting} />
          <p>Make the changes below, then tell the customer the proposal is updated (that resolves these requests), or answer each one.</p>
          <MessagePanel actor={user} kind="quote_updated" id={id} noun="updated proposal" path={`/quotes/${id}`} />
        </section>
      )}

      <section aria-labelledby="li" className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="li" className="text-xl font-semibold">
            Line Items
          </h2>
          {!ro && (
            <div className="flex flex-wrap gap-2">
              <AddMultipleDialog action={A.addMultipleItemsAction.bind(null, id)} catalog={cat} packages={pkgs} />
              <ItemDialog button="Add Optional" title="Add optional item" action={A.quoteItemAction.bind(null, id, null)} catalog={cat} packages={pkgs} write={write} taxRateBps={q.taxRateBps} initial={{ ...blank, optional: true }} />
              <ItemDialog button="Add Text" title="Add a description line" action={A.quoteItemAction.bind(null, id, null)} catalog={[]} packages={pkgs} initial={{ ...blank, textOnly: true }} />
              <ItemDialog button="Add Item" className="btn-primary" title="Add item" action={A.quoteItemAction.bind(null, id, null)} catalog={cat} packages={pkgs} write={write} taxRateBps={q.taxRateBps} initial={blank} />
            </div>
          )}
        </div>
        {q.items.length === 0 ? (
          <p className="mt-4 rounded-md bg-blue-50 p-3 text-sm text-blue-900">No line items yet. Add the work, or pick from your products and services.</p>
        ) : (
          <SortLines ids={q.items.map((i) => i.id)} action={A.reorderQuoteItemsAction.bind(null, id)}>
          <div className="relative mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-gray-500">
                <tr className="border-b border-gray-200">
                  {!ro && <th><span className="sr-only">Reorder</span></th>}
                  <th className="py-2 pr-3 font-medium">Product / service</th>
                  {pkgs.length > 0 && <th className="py-2 pr-3 font-medium">Package</th>}
                  <th className="py-2 pr-3 text-right font-medium">Quantity</th>
                  <th className="py-2 pr-3 text-right font-medium">Price</th>
                  <th className="py-2 pr-3 text-right font-medium">Subtotal</th>
                  <th className="py-2 pr-3 text-right font-medium">Tax</th>
                  <th className="py-2 pr-3 text-right font-medium">Total</th>
                  {!ro && <th className="py-2 text-right font-medium">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {q.items.map((i) => {
                  const cells = (
                    <>
                    <td className="py-3 pr-3">
                      <span className="font-medium text-gray-900">{i.name}</span>
                      {i.optional && <span className="ml-2 rounded bg-purple-100 px-1.5 py-0.5 text-xs text-purple-800">Optional</span>}
                      {i.textOnly && <span className="ml-2 rounded bg-gray-100 px-1.5 py-0.5 text-xs text-gray-600">Text</span>}
                      {!i.textOnly && <span className="ml-2 text-xs text-gray-500">{ITEM_KINDS[i.kind as keyof typeof ITEM_KINDS] ?? "Service"}</span>}
                      {!i.taxable && !i.textOnly && <span className="ml-2 text-xs text-gray-500">No tax</span>}
                      {measurementsText(measurementsOf(i.measurements)) && <p className="mt-0.5 text-xs text-gray-600">{measurementsText(measurementsOf(i.measurements))}</p>}
                      {i.description && <p className="mt-1 line-clamp-2 max-w-xl text-xs whitespace-pre-line text-gray-500">{i.description}</p>}
                      <LineFiles name={i.name} quoteId={id} files={q.files.map((f) => ({ id: f.id, name: f.name, contentType: f.contentType }))} fileIds={i.fileIds} save={A.itemFilesAction.bind(null, id, i.id)} upload={A.itemFileUploadAction.bind(null, id, i.id)} />
                    </td>
                    {pkgs.length > 0 && (
                      <td className="py-3 pr-3 text-gray-700">{q.packages.find((x) => x.id === i.packageId)?.name ?? "Every package"}</td>
                    )}
                    <td className="py-3 pr-3 text-right">{i.textOnly ? "" : `${i.qty} ${i.unit}`}</td>
                    <td className="py-3 pr-3 text-right">{i.textOnly ? "" : usd(i.unitCents)}</td>
                    <td className="py-3 pr-3 text-right">{i.textOnly ? "" : usd(itemCents(i))}</td>
                    <td className="py-3 pr-3 text-right">{i.textOnly ? "" : usd(i.taxable ? Math.round((itemCents(i) * q.taxRateBps) / 10_000) : 0)}</td>
                    <td className="py-3 pr-3 text-right font-medium">{i.textOnly ? "" : usd(itemCents(i) + (i.taxable ? Math.round((itemCents(i) * q.taxRateBps) / 10_000) : 0))}</td>
                    {!ro && (
                      <td className="py-2 text-right">
                        <div className="flex flex-wrap justify-end gap-1">
                          <ItemDialog
                            button="Edit"
                            label={`Edit ${i.name}`}
                            className="btn-secondary px-2 py-1 text-xs"
                            title={`Edit ${i.name}`}
                            action={A.quoteItemAction.bind(null, id, i.id)}
                            catalog={cat}
                            packages={pkgs}
                            write={write}
                            taxRateBps={q.taxRateBps}
                            initial={{ name: i.name, description: i.description, qty: i.qty, unit: i.unit, unitCents: i.unitCents, taxable: i.taxable, optional: i.optional, textOnly: i.textOnly, packageId: i.packageId, kind: i.kind, measurements: measurementsOf(i.measurements) }}
                          />
                          <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Move ${i.name} up`} action={A.moveQuoteItemAction.bind(null, id, i.id, "up")}>
                            ↑
                          </ActionButton>
                          <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Move ${i.name} down`} action={A.moveQuoteItemAction.bind(null, id, i.id, "down")}>
                            ↓
                          </ActionButton>
                          <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Copy ${i.name}`} action={A.duplicateQuoteItemAction.bind(null, id, i.id)}>
                            Copy
                          </ActionButton>
                          <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" label={`Remove ${i.name}`} ask={`Remove "${i.name}"?`} action={A.deleteQuoteItemAction.bind(null, id, i.id)}>
                            Remove
                          </ActionButton>
                        </div>
                      </td>
                    )}
                    </>
                  );
                  return ro ? (
                    <tr key={i.id} className="border-b border-gray-100 align-top">
                      {cells}
                    </tr>
                  ) : (
                    <SortableRow key={i.id} id={i.id} name={i.name}>
                      {cells}
                    </SortableRow>
                  );
                })}
              </tbody>
            </table>
          </div>
          </SortLines>
        )}
      </section>

      <section aria-labelledby="pk" className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="pk" className="text-xl font-semibold">
            Packages
          </h2>
          {!ro && (
            <FormDialog button="Add Package" className="btn-primary" title="Add package" action={A.quotePackageAction.bind(null, id, null)}>
              <PackageFields />
            </FormDialog>
          )}
        </div>
        {q.packages.length === 0 ? (
          <p className="mt-4 rounded-md bg-blue-50 p-3 text-sm text-blue-900">
            Optional. Packages let the customer pick one choice (for example Silver, Gold, Platinum). Lines in a package count only when the customer picks it; lines in no package come with
            every package.
          </p>
        ) : (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {q.packages.map((pk) => {
              const lines = q.items.filter((i) => i.packageId === pk.id);
              return (
                <article key={pk.id} aria-label={`Package ${pk.name}`} className="rounded-lg border border-gray-200 p-4">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="flex items-center gap-2 font-semibold">
                      {pk.name}
                      {pk.recommended && <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-800">Recommended</span>}
                    </h3>
                    <span className="text-right text-sm font-semibold">
                      {usd(quoteTotals(q, { packageId: pk.id }).totalCents)}
                      <span className="block text-xs font-normal text-gray-500">customer sees, with tax</span>
                    </span>
                  </div>
                  {pk.description && <p className="mt-1 text-sm text-gray-600">{pk.description}</p>}
                  <p className="mt-2 text-xs text-gray-500">
                    {lines.length} line{lines.length === 1 ? "" : "s"}
                    {pk.priceCents !== null ? `, typed price ${usd(pk.priceCents)}` : ", price adds up its lines"}
                    {q.items.some((i) => i.packageId === null && !i.optional && !i.textOnly) ? " + the lines in every package" : ""}
                    {pk.priceCents !== null && !pk.taxManual ? ", no tax on the price" : ""}
                  </p>
                  {!ro && (
                    <div className="mt-3 flex gap-2">
                      <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title={`Edit ${pk.name}`} action={A.quotePackageAction.bind(null, id, pk.id)}>
                        <PackageFields v={pk} />
                      </FormDialog>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs" action={A.recommendQuotePackageAction.bind(null, id, pk.recommended ? null : pk.id)}>
                        {pk.recommended ? "Remove recommendation" : "Mark as Recommended"}
                      </ActionButton>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" ask={`Remove the package "${pk.name}"? Its lines stay, for every package.`} action={A.deleteQuotePackageAction.bind(null, id, pk.id)}>
                        Remove
                      </ActionButton>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section aria-labelledby="totals" className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 id="totals" className="text-xl font-semibold">
          Totals
        </h2>
        {q.packages.length > 0 && <p className="mt-1 text-sm text-gray-500">With the first package ({q.packages[0]!.name}) and no add-ons, until the customer chooses.</p>}
        <dl className="mt-3 ml-auto max-w-sm space-y-1 text-sm">
          <Line label="Subtotal" value={usd(q.totals.subtotalCents)} />
          {q.totals.discountCents > 0 && <Line label={`${q.discountLabel || "Discount"}${q.discountBps ? ` (${formatPct(q.discountBps)})` : ""}`} value={`-${usd(q.totals.discountCents)}`} />}
          <Line label={`Tax (${formatPct(q.taxRateBps)})`} value={usd(q.totals.taxCents)} />
          <div className="flex justify-between rounded-md bg-gray-700 px-3 py-2 text-base font-semibold text-white">
            <dt>Total</dt>
            <dd data-testid="builder-total">{usd(q.totals.totalCents)}</dd>
          </div>
          <Line label={q.depositCents === null ? `Deposit (${formatPct(q.depositBps)})` : "Deposit"} value={usd(q.totals.depositCents)} />
        </dl>
        {!ro && (
          <div className="mt-3 flex justify-end">
            <FormDialog button={q.discountCents || q.discountBps ? "Change discount" : "Apply discount"} title="Discount" action={A.quoteDiscountAction.bind(null, id)}>
              {savedDiscounts.length > 0 && (
                <label className="block">
                  <span className="label">Saved discount</span>
                  <select name="discountId" className="input" defaultValue="">
                    <option value="">None, type one in below</option>
                    {savedDiscounts.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}, {discountValue(d)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="grid gap-4 sm:grid-cols-2">
                <label>
                  <span className="label">Discount in</span>
                  <select name="discountKind" className="input" defaultValue={q.discountBps ? "percent" : "amount"}>
                    <option value="amount">Dollars</option>
                    <option value="percent">Percent of the subtotal</option>
                  </select>
                </label>
                <label>
                  <span className="label">Discount</span>
                  <input name="discount" className="input" inputMode="decimal" defaultValue={q.discountBps ? String(q.discountBps / 100) : q.discountCents ? (q.discountCents / 100).toFixed(2) : ""} placeholder="0" />
                </label>
                <label className="sm:col-span-2">
                  <span className="label">Label (shown to the customer)</span>
                  <input name="discountLabel" className="input" defaultValue={q.discountLabel} maxLength={120} placeholder="e.g. Winter special" />
                </label>
              </div>
              <p className="text-xs text-gray-500">Comes off before tax. A percent follows what the customer picks. Leave it blank to remove the discount.</p>
            </FormDialog>
          </div>
        )}
        {!ro && q.totals.depositCents > 0 && (
          <details className="mt-3 border-t pt-3">
            <summary className="cursor-pointer text-sm font-medium">How the customer can pay the deposit</summary>
            <p className="mt-2 text-sm text-gray-600">After approving, the customer sees a Pay your deposit box with these choices (Settings -&gt; Payments sets the fees).</p>
            {(() => {
              const ps = paymentSettingsOf(q.company.payments);
              if (ps.cardOn && ps.achOn) return null;
              return (
                <p role="note" className="mt-2 rounded-md bg-amber-50 p-2 text-sm text-amber-950">
                  {!ps.cardOn && !ps.achOn ? "Card and bank (ACH) payments are" : !ps.cardOn ? "Card payments are" : "Bank (ACH) payments are"} off for the whole company; turn them on in{" "}
                  <Link href="/settings?section=payments" className="underline">
                    Settings → Payments
                  </Link>{" "}
                  first.
                </p>
              );
            })()}
            <div className="mt-2">
              <PayOptionsForm what={{ quoteId: id }} path={`/quotes/${id}`} value={payOptionsOf(q.payOptions, paymentSettingsOf(q.company.payments).deposit)} own={Boolean(q.payOptions)} deposit />
            </div>
          </details>
        )}
      </section>

      {q.status === "accepted" && (
        <section aria-labelledby="cos" className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 id="cos" className="text-xl font-semibold">
              Change Orders
            </h2>
            <ActionButton className="btn-primary" action={CO.newChangeOrderAction.bind(null, id)}>
              New Change Order
            </ActionButton>
          </div>
          <p className="mt-1 text-sm text-gray-600">
            This proposal is approved, so it can&apos;t change. To add or take off work, start a change order. Contract: {usd(q.acceptedTotalCents ?? q.totals.totalCents)} proposal
            {acceptedCos ? ` + ${usd(acceptedCos)} in accepted change orders = ${usd((q.acceptedTotalCents ?? q.totals.totalCents) + acceptedCos)}` : ""}.
          </p>
          {requests.length > 0 && (
            <div className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-950">
              <h3 className="font-semibold">The customer asked for</h3>
              <div className="mt-2">
                <ChangeRequestList quoteId={id} requests={requests} />
              </div>
            </div>
          )}
          {changeOrders.length > 0 && (
            <ul className="mt-3 divide-y divide-gray-100 rounded-lg border border-gray-200">
              {changeOrders.map((x) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span className="flex items-center gap-3">
                    <Badge label={CHANGE_ORDER_STATUS_LABEL[x.status]} tone={CHANGE_ORDER_STATUS_TONE[x.status]} />
                    <Link href={`/change-orders/${x.id}`} className="font-semibold text-gray-900 hover:underline" aria-label={`Change order ${x.number}`}>
                      Change Order {x.number}
                    </Link>
                    <span className="text-gray-600">{x.title || x.items.map((i) => i.name).join(", ")}</span>
                  </span>
                  <span className="font-mono">{usd(x.status === "accepted" ? (x.acceptedTotalCents ?? x.totals.totalCents) : x.totals.totalCents)}</span>
                </li>
              ))}
            </ul>
          )}
          {declined.length > 0 && (
            <div className="mt-4">
              <h3 className="text-sm font-semibold text-gray-500">Declined options</h3>
              <ul className="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-200">
                {declined.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 text-sm">
                    <span>{i.name}</span>
                    <span className="flex items-center gap-3">
                      <span className="font-mono">{usd(itemCents(i))}</span>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Add ${i.name} to a change order`} action={CO.addDeclinedOptionAction.bind(null, id, i.id)}>
                        Add To Change Order
                      </ActionButton>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      )}

      <nav aria-label="Proposal sections" className="flex flex-wrap gap-2">
        {TABS.map((t) => (
          <Link key={t.key} href={`/quotes/${id}?tab=${t.key}`} aria-current={tab === t.key ? "page" : undefined} className={`rounded-full px-4 py-1.5 text-sm font-medium ${tab === t.key ? "bg-brand text-white" : "bg-gray-100 text-gray-700 hover:bg-gray-200"}`}>
            {t.label}
            {t.key === "sections" && q.sections.length ? ` (${q.sections.length})` : ""}
            {t.key === "attachments" && q.files.length ? ` (${q.files.length})` : ""}
          </Link>
        ))}
      </nav>

      <section aria-label={TABS.find((t) => t.key === tab)!.label} className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        {tab === "settings" && (
          <SettingsForm
            action={A.quoteSettingsAction.bind(null, id)}
            disabled={ro}
            people={people}
            initial={{
              countersignUserId: q.countersignUserId,
              videoUrl: q.videoUrl,
              depositBps: q.depositBps,
              depositCents: q.depositCents,
              taxRateBps: q.taxRateBps,
              milestones: q.milestones.map((m) => ({ label: m.label, percentBps: m.percentBps, cents: m.cents })),
              flags: { showSchedule: q.showSchedule, showSchedulePct: q.showSchedulePct, quantityOnly: q.quantityOnly, hideTotal: q.hideTotal, hideTopDeposit: q.hideTopDeposit, hideBottomDeposit: q.hideBottomDeposit, allowReject: q.allowReject, allowChanges: q.allowChanges, countersign: q.countersign },
            }}
          />
        )}
        {tab === "sections" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-gray-600">Free-form sections (scope of work, warranty, timeline…) shown on the customer&apos;s proposal.</p>
              {!ro && (
                <FormDialog button="Add custom section" className="btn-primary" title="Add custom section" wide action={A.quoteSectionAction.bind(null, id, null)}>
                  <SectionFields templates={sectionTemplates.map((t) => ({ title: t.title, body: t.body }))} />
                </FormDialog>
              )}
            </div>
            {q.sections.length === 0 && <p className="rounded-md bg-gray-50 p-3 text-sm text-gray-600">No custom sections yet.</p>}
            {q.sections.map((s) => (
              <article key={s.id} aria-label={s.title} className="rounded-lg border border-gray-200 p-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h3 className="font-semibold">{s.title}</h3>
                  {!ro && (
                    <div className="flex flex-wrap gap-1">
                      <FormDialog button="Edit" className="btn-secondary px-2 py-1 text-xs" title={`Edit ${s.title}`} wide action={A.quoteSectionAction.bind(null, id, s.id)}>
                        <SectionFields v={s} />
                      </FormDialog>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Move ${s.title} up`} action={A.moveQuoteSectionAction.bind(null, id, s.id, "up")}>
                        ↑
                      </ActionButton>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs" label={`Move ${s.title} down`} action={A.moveQuoteSectionAction.bind(null, id, s.id, "down")}>
                        ↓
                      </ActionButton>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" ask={`Remove the section "${s.title}"?`} action={A.deleteQuoteSectionAction.bind(null, id, s.id)}>
                        Remove
                      </ActionButton>
                    </div>
                  )}
                </div>
                <p className="mt-2 line-clamp-4 text-sm whitespace-pre-line text-gray-600">{s.body}</p>
              </article>
            ))}
            <article aria-label="Terms and conditions" className="rounded-lg border border-gray-200 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="font-semibold">Terms and conditions</h3>
                  <p className="text-xs text-gray-500">
                    {q.customTerms ? "Written for this proposal only." : (
                      <>
                        From <Link href="/settings?section=proposals" className="text-brand">Settings, Proposals</Link>, used on every proposal.
                      </>
                    )}
                  </p>
                </div>
                {!ro && (
                  <div className="flex flex-wrap gap-1">
                    <FormDialog button="Edit terms for this proposal" className="btn-secondary px-2 py-1 text-xs" title="Terms for this proposal" wide action={A.quoteTermsAction.bind(null, id)}>
                      <label className="block">
                        <span className="label">Terms (only this proposal changes)</span>
                        <textarea name="terms" rows={14} className="input mt-1" defaultValue={q.effectiveTerms} required />
                      </label>
                    </FormDialog>
                    {q.customTerms && (
                      <ActionButton className="btn-secondary px-2 py-1 text-xs" ask="Use the terms from Settings on this proposal instead?" action={A.resetQuoteTermsAction.bind(null, id)}>
                        Use terms from Settings
                      </ActionButton>
                    )}
                  </div>
                )}
              </div>
              <p className="mt-2 line-clamp-4 text-sm whitespace-pre-line text-gray-600">{q.effectiveTerms || "No terms yet. Add them in Settings, Proposals, or write terms for this proposal."}</p>
            </article>
          </div>
        )}
        {tab === "notes" && (
          <div className="space-y-4">
            <dl className="grid gap-4 sm:grid-cols-3">
              {[
                ["Note to the customer", q.clientNote],
                ["Crew note (inside only)", q.crewNote],
                ["Company note (inside only)", q.companyNote],
              ].map(([label, text]) => (
                <div key={label} className="rounded-lg bg-gray-50 p-3">
                  <dt className="text-xs font-semibold text-gray-500">{label}</dt>
                  <dd className="mt-1 text-sm whitespace-pre-line text-gray-800">{text || "—"}</dd>
                </div>
              ))}
            </dl>
            <NotesForm id={id} q={q} />
          </div>
        )}
        {tab === "attachments" && (
          <div className="space-y-4">
            <FormDialog button="Add file" className="btn-primary" title="Add a photo or PDF" action={A.quoteFileAction.bind(null, id)}>
              <input type="file" name="file" accept="image/*,application/pdf" className="block text-sm" required />
              <p className="text-xs text-gray-500">Up to 4 MB. Shared files show on the customer&apos;s proposal.</p>
            </FormDialog>
            {q.files.length === 0 ? (
              <p className="rounded-md bg-gray-50 p-3 text-sm text-gray-600">No files yet.</p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {q.files.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                    <a href={`/quotes/${id}/files/${f.id}`} target="_blank" rel="noreferrer" className="text-brand hover:underline">
                      {f.name}
                    </a>
                    <span className="flex items-center gap-2">
                      <span className="text-xs text-gray-500">{f.shared ? "Customer sees it" : "Office only"}</span>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs" action={A.quoteFileSharedAction.bind(null, id, f.id, !f.shared)}>
                        {f.shared ? "Hide from customer" : "Show to customer"}
                      </ActionButton>
                      <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" ask={`Delete ${f.name}?`} action={A.deleteQuoteFileAction.bind(null, id, f.id)}>
                        Delete
                      </ActionButton>
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {tab === "booking" &&
          (booking ? (
            <div className="space-y-4">
              <RequestCard dealId={q.job.deal!.id} />
              <Link href={`/sales/${q.job.deal!.id}`} className="text-sm text-brand hover:underline">
                Their photos are on the deal
              </Link>
            </div>
          ) : (
            <p className="rounded-md bg-gray-50 p-3 text-sm text-gray-600">No booking form data. When the customer comes in through a booking form, their answers show here.</p>
          ))}
        {tab === "activity" && (
          <ol className="space-y-3">
            {log.length === 0 && <li className="text-sm text-gray-500">Nothing yet.</li>}
            {log.map((a) => (
              <li key={a.id} className="text-sm">
                <p className="text-gray-900">{a.body}</p>
                <p className="text-xs text-gray-500">
                  {formatDateTime(a.createdAt)}, {a.user?.name ?? ((a.data as { system?: string } | null)?.system || "System")}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section aria-label="Proposal actions" className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        {q.editable ? (
          <div className="space-y-3">
            <SendButtons send={A.sendQuoteAction.bind(null, id)} text={A.textQuoteAction.bind(null, id)} status={q.status} canText={false} />
            <MessagePanel actor={user} kind="quote" id={id} noun="proposal" path={`/quotes/${id}`} />
          </div>
        ) : (
          <p className="text-sm text-gray-600">This proposal is {status.toLowerCase()}. Duplicate it to make changes.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {q.editable && (
            <StaffApprove
              action={A.approveQuoteAction.bind(null, id)}
              packages={pkgs}
              optional={optional.map((o) => ({ id: o.id, name: o.name + (o.packageId ? ` (${q.packages.find((x) => x.id === o.packageId)?.name})` : ""), cents: itemCents(o) }))}
              customerName={c?.name ?? ""}
            />
          )}
          <FormDialog button="Save as template" title="Save as template" action={A.saveTemplateAction.bind(null, id)}>
            <label className="block">
              <span className="label">Template name</span>
              <input name="name" className="input" required maxLength={120} defaultValue={q.displayName || q.job.title} />
            </label>
            <p className="text-xs text-gray-500">Saves the lines, packages, sections, deposit and display settings. Customer details aren&apos;t saved.</p>
          </FormDialog>
          <ActionButton action={A.duplicateQuoteAction.bind(null, id)}>Duplicate</ActionButton>
          {q.status !== "accepted" && q.status !== "archived" && (
            <ActionButton ask="Archive this proposal? The customer's link will say it's no longer active." action={A.archiveQuoteAction.bind(null, id)}>
              Archive
            </ActionButton>
          )}
          {q.status === "draft" && (
            <ActionButton className="btn-secondary text-red-700" ask="Delete this draft proposal?" action={A.deleteQuoteAction.bind(null, id)}>
              Delete
            </ActionButton>
          )}
        </div>
      </section>
      <p className="text-center text-xs text-gray-400">
        Started {formatDateTime(q.createdAt)} by {q.createdByName || "—"}
      </p>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-2">
      <dt className="font-semibold text-gray-500">{label}</dt>
      <dd className="text-gray-900">{value}</dd>
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between px-3">
      <dt className="text-gray-600">{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function PackageFields({ v }: { v?: { name: string; description: string; priceCents: number | null; taxManual: boolean; hideNotIncluded: boolean } }) {
  return (
    <div className="space-y-4">
      <label className="block">
        <span className="label">Package name</span>
        <input name="name" className="input" required maxLength={120} defaultValue={v?.name} placeholder="e.g. Gold" />
      </label>
      <label className="block">
        <span className="label">Description</span>
        <textarea name="description" className="input" rows={3} maxLength={500} defaultValue={v?.description} />
      </label>
      <label className="block">
        <span className="label">Package price ($)</span>
        <input name="price" className="input" inputMode="decimal" defaultValue={v?.priceCents != null ? (v.priceCents / 100).toFixed(2) : ""} placeholder="Leave blank to add up its lines" />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="taxManual" defaultChecked={v?.taxManual ?? true} /> Charge tax on a typed package price
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="hideNotIncluded" defaultChecked={v?.hideNotIncluded ?? false} className="mt-0.5" />
        <span>Hide lines that aren&apos;t in this package (instead of showing them as &quot;not in this package&quot;)</span>
      </label>
    </div>
  );
}

function SectionFields({ v, templates = [] }: { v?: { title: string; body: string }; templates?: { title: string; body: string }[] }) {
  return (
    <div className="space-y-4">
      {templates.length > 0 && (
        <p className="text-sm text-gray-600">
          Saved sections: {templates.map((t) => t.title).join(", ")}. Copy one from Proposals → Templates, or type a new one.
        </p>
      )}
      <label className="block">
        <span className="label">Section title</span>
        <input name="title" className="input" required maxLength={200} defaultValue={v?.title} placeholder="e.g. Warranty" />
      </label>
      <label className="block">
        <span className="label">Section content</span>
        <textarea name="body" className="input" rows={10} maxLength={50_000} defaultValue={v?.body} />
      </label>
      {!v && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="saveAsTemplate" /> Save this section as a template too
        </label>
      )}
    </div>
  );
}

function NotesForm({ id, q }: { id: string; q: { clientNote: string; crewNote: string; companyNote: string; editable: boolean } }) {
  return (
    <FormDialog button="Edit notes" title="Notes" wide action={A.quoteNotesAction.bind(null, id)}>
      <label className="block">
        <span className="label">Note to the customer (shown at the top of the proposal)</span>
        <textarea name="clientNote" className="input" rows={4} maxLength={10_000} defaultValue={q.clientNote} readOnly={!q.editable} />
      </label>
      <label className="block">
        <span className="label">Crew note (inside only)</span>
        <textarea name="crewNote" className="input" rows={3} maxLength={10_000} defaultValue={q.crewNote} />
      </label>
      <label className="block">
        <span className="label">Company note (inside only)</span>
        <textarea name="companyNote" className="input" rows={3} maxLength={10_000} defaultValue={q.companyNote} />
      </label>
    </FormDialog>
  );
}
