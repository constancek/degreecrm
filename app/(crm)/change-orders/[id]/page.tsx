import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ActionButton } from "@/components/ui/action-button";
import { Badge } from "@/components/ui/badge";
import { FormDialog } from "@/components/ui/form-dialog";
import { companyScope } from "@/lib/company-scope";
import { SendPanel as MessagePanel } from "@/components/messages/send-panel";
import { formatDateTime, initials } from "@/lib/format";
import { formatCents, lineTotalCents } from "@/lib/money";
import { CHANGE_ORDER_STATUS_LABEL, CHANGE_ORDER_STATUS_TONE, formatPct } from "@/lib/quote-math";
import { NotFoundError } from "@/lib/services/actor";
import { changeOrderActivity, getChangeOrder } from "@/lib/services/change-orders";
import { listCatalog } from "@/lib/services/quotes";
import * as A from "../../change-order-actions";
import { writeItemAction } from "../../quote-actions";
import { ItemDialog, SendButtons, type ItemValue } from "../../quotes/[id]/builder-parts";

export const metadata: Metadata = { title: "Change order" };

const usd = (c: number) => formatCents(c, { cents: true });

export default async function ChangeOrderPage({ params }: PageProps<"/change-orders/[id]">) {
  const { user, current } = await companyScope();
  if (current.kind !== "remodel") redirect("/pipeline");
  const { id } = await params;
  const c = await getChangeOrder(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const [catalog, log] = await Promise.all([listCatalog(user, c.companyId), changeOrderActivity(user, id)]);
  const cust = c.job.customer;
  const ro = !c.editable;
  const blank: ItemValue = { name: "", description: "", qty: 1, unit: "ea", unitCents: 0, taxable: c.taxRateBps > 0, optional: false, textOnly: false, packageId: null };
  const cat = catalog.filter((x) => x.active).map((x) => ({ id: x.id, name: x.name, description: x.description, unit: x.unit, unitCents: x.unitCents, taxable: x.taxable }));
  const total = c.status === "accepted" ? (c.acceptedTotalCents ?? c.totals.totalCents) : c.totals.totalCents;

  const write = writeItemAction.bind(null, c.companyId);

  return (
    <div className="w-full max-w-5xl space-y-6 p-4 sm:p-6">
      <nav aria-label="Breadcrumb" className="text-sm text-gray-500">
        <Link href="/change-orders" className="text-brand hover:underline">
          Change Orders
        </Link>
        {" › "}
        {c.number}
      </nav>

      <section aria-label="Change order header" className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex gap-4">
            <span className="flex size-14 shrink-0 items-center justify-center rounded-full bg-brand text-lg font-semibold text-white">{initials(cust?.name ?? "?")}</span>
            <div className="space-y-1 text-sm">
              {cust && (
                <Link href={`/customers/${cust.id}`} className="text-base font-semibold text-brand hover:underline">
                  {cust.name}
                </Link>
              )}
              <p className="text-gray-700">{c.job.title}</p>
            </div>
          </div>
          <div className="text-right">
            <h1 className="text-3xl font-semibold tracking-tight">Change Order {c.number}</h1>
            {c.title && <p className="text-sm text-gray-600">{c.title}</p>}
            <div className="mt-2 flex justify-end">
              <Badge label={CHANGE_ORDER_STATUS_LABEL[c.status]} tone={CHANGE_ORDER_STATUS_TONE[c.status]} />
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={`/quotes/${c.quoteId}`} className="btn-secondary">
            Proposal {c.quote.number}
          </Link>
          <Link href={`/jobs/${c.jobId}`} className="btn-secondary">
            Job {c.job.number}
          </Link>
          <Link href={`/change-orders/${id}/preview`} className="btn-secondary">
            Customer view
          </Link>
          <a href={`/change-orders/${id}/pdf`} className="btn-secondary">
            PDF
          </a>
          {!ro && (
            <FormDialog button="Edit details" title="Change order details" wide action={A.changeOrderMetaAction.bind(null, id)}>
              <label className="block">
                <span className="label">Title (shown to the customer)</span>
                <input name="title" className="input" defaultValue={c.title} maxLength={200} placeholder={`Change to ${c.quote.displayName || c.job.title}`} />
              </label>
              <label className="block">
                <span className="label">Why the change (shown to the customer)</span>
                <textarea name="note" className="input" rows={5} defaultValue={c.note} maxLength={20_000} placeholder="e.g. Rot found behind the tub wall during demo" />
              </label>
              <label className="block max-w-40">
                <span className="label">Tax rate (%)</span>
                <input name="tax" className="input" inputMode="decimal" defaultValue={String(c.taxRateBps / 100)} />
              </label>
            </FormDialog>
          )}
        </div>
        <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-2 border-t border-gray-100 pt-4 text-xs">
          <Meta label="Created" value={`${formatDateTime(c.createdAt)}${c.createdByName ? ` by ${c.createdByName}` : ""}`} />
          <Meta label="Sent" value={c.sentAt ? formatDateTime(c.sentAt) : "Not yet"} />
          <Meta label="Viewed" value={c.viewedAt ? formatDateTime(c.viewedAt) : "Not yet"} />
          <Meta label="Job total now" value={usd(c.job.totalCents)} />
        </dl>
        {c.status === "accepted" && (
          <p role="status" className="mt-4 rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">
            Accepted by {c.signerName} on {formatDateTime(c.acceptedAt!)} for {usd(total)}
            {c.signatureMethod === "staff" ? ` (${c.typedSignature})` : c.signatureMethod === "dripjobs" ? " (in DripJobs)" : " with an electronic signature"}.{" "}
            {c.signatureMethod !== "staff" && c.signerIp ? `IP ${c.signerIp}.` : ""}
          </p>
        )}
        {c.status === "cancelled" && <p className="mt-4 rounded-md bg-gray-100 p-3 text-sm text-gray-700">Cancelled {c.cancelledAt ? formatDateTime(c.cancelledAt) : ""}. Nothing on the job changed.</p>}
      </section>

      {c.note && (
        <section aria-label="Why the change" className="rounded-xl border border-gray-200 bg-white p-5 text-sm whitespace-pre-line text-gray-800 shadow-sm">
          {c.note}
        </section>
      )}

      <section aria-labelledby="li" className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="li" className="text-xl font-semibold">
            Changes
          </h2>
          {!ro && <ItemDialog simple button="Add Item" className="btn-primary" title="Add a line" action={A.changeOrderItemAction.bind(null, id, null)} catalog={cat} packages={[]} write={write} initial={blank} />}
        </div>
        {c.items.length === 0 ? (
          <p className="mt-4 rounded-md bg-blue-50 p-3 text-sm text-blue-900">No lines yet. Add the extra work, or a line with a minus price for work taken off.</p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-gray-500">
                <tr className="border-b border-gray-200">
                  <th className="py-2 pr-3 font-medium">Product / service</th>
                  <th className="py-2 pr-3 text-right font-medium">Quantity</th>
                  <th className="py-2 pr-3 text-right font-medium">Price</th>
                  <th className="py-2 pr-3 text-right font-medium">Total</th>
                  {!ro && <th className="py-2 text-right font-medium">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {c.items.map((i) => (
                  <tr key={i.id} className="border-b border-gray-100 align-top">
                    <td className="py-3 pr-3">
                      <span className="font-medium text-gray-900">{i.name}</span>
                      {!i.taxable && <span className="ml-2 text-xs text-gray-500">No tax</span>}
                      {i.description && <p className="mt-1 line-clamp-2 max-w-xl text-xs whitespace-pre-line text-gray-500">{i.description}</p>}
                    </td>
                    <td className="py-3 pr-3 text-right">
                      {i.qty} {i.unit}
                    </td>
                    <td className="py-3 pr-3 text-right">{usd(i.unitCents)}</td>
                    <td className={`py-3 pr-3 text-right font-medium ${i.unitCents < 0 ? "text-emerald-700" : ""}`}>{usd(lineTotalCents(i))}</td>
                    {!ro && (
                      <td className="py-2 text-right">
                        <div className="flex flex-wrap justify-end gap-1">
                          <ItemDialog
                            simple
                            button="Edit"
                            label={`Edit ${i.name}`}
                            className="btn-secondary px-2 py-1 text-xs"
                            title={`Edit ${i.name}`}
                            action={A.changeOrderItemAction.bind(null, id, i.id)}
                            catalog={cat}
                            packages={[]}
                            write={write}
                            initial={{ ...blank, name: i.name, description: i.description, qty: i.qty, unit: i.unit, unitCents: i.unitCents, taxable: i.taxable }}
                          />
                          <ActionButton className="btn-secondary px-2 py-1 text-xs text-red-700" label={`Remove ${i.name}`} ask={`Remove "${i.name}"?`} action={A.deleteChangeOrderItemAction.bind(null, id, i.id)}>
                            Remove
                          </ActionButton>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <dl className="mt-4 ml-auto max-w-sm space-y-1 text-sm">
          <Line label="Subtotal" value={usd(c.totals.subtotalCents)} />
          <Line label={`Tax (${formatPct(c.taxRateBps)})`} value={usd(c.totals.taxCents)} />
          <div className="flex justify-between rounded-md bg-gray-700 px-3 py-2 text-base font-semibold text-white">
            <dt>Total</dt>
            <dd data-testid="co-builder-total">{usd(c.totals.totalCents)}</dd>
          </div>
        </dl>
      </section>

      <section aria-label="Change order actions" className="flex flex-wrap items-start justify-between gap-4 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        {c.editable ? (
          <div className="space-y-3">
            <SendButtons noun="change order" send={A.sendChangeOrderAction.bind(null, id)} text={A.textChangeOrderAction.bind(null, id)} status={c.status} canText={false} />
            <MessagePanel actor={user} kind="change_order" id={id} noun="change order" path={`/change-orders/${id}`} />
          </div>
        ) : c.status === "accepted" ? (
          <div className="space-y-3">
            <p className="text-sm text-gray-600">This change order is accepted. A further change needs a new change order. Let the customer know it went through:</p>
            <MessagePanel actor={user} kind="change_order_accepted" id={id} noun="confirmation" path={`/change-orders/${id}`} />
          </div>
        ) : (
          <p className="text-sm text-gray-600">This change order is {CHANGE_ORDER_STATUS_LABEL[c.status].toLowerCase()}. A further change needs a new change order.</p>
        )}
        <div className="flex flex-wrap gap-2">
          {c.editable && (
            <FormDialog button="Mark as accepted" title="Mark as accepted" submit="Mark accepted" action={A.acceptChangeOrderAction.bind(null, id)}>
              <p className="text-sm text-gray-600">For a customer who said yes on paper, by phone or on site. The job total goes up by {usd(c.totals.totalCents)}{c.totals.totalCents > 0 ? " and its invoice is opened and emailed to the customer" : ""}.</p>
              <label className="block">
                <span className="label">Approved by</span>
                <input name="signerName" className="input" defaultValue={cust?.name ?? ""} required maxLength={200} />
              </label>
              <label className="block">
                <span className="label">Note (optional)</span>
                <input name="note" className="input" maxLength={300} placeholder="e.g. Approved by phone with Tiffany" />
              </label>
            </FormDialog>
          )}
          {c.status === "accepted" && !c.invoiceId && c.totals.totalCents > 0 && <ActionButton action={A.changeOrderInvoiceAction.bind(null, id)}>Draft an invoice for it</ActionButton>}
          {c.invoiceId && (
            <Link href={`/jobs/${c.jobId}?tab=invoices`} className="btn-secondary">
              See its invoice
            </Link>
          )}
          {c.status === "sent" && (
            <ActionButton ask="Cancel this change order? The customer's link will say it was cancelled." action={A.cancelChangeOrderAction.bind(null, id)}>
              Cancel it
            </ActionButton>
          )}
          {c.status === "draft" && (
            <ActionButton className="btn-secondary text-red-700" ask="Delete this pending change order?" action={A.deleteChangeOrderAction.bind(null, id)}>
              Delete
            </ActionButton>
          )}
        </div>
      </section>

      <section aria-labelledby="log" className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <h2 id="log" className="text-lg font-semibold">
          Activity log
        </h2>
        <ol className="mt-3 space-y-3">
          {log.length === 0 && <li className="text-sm text-gray-500">Nothing yet.</li>}
          {log.map((a) => (
            <li key={a.id} className="text-sm">
              <p className="text-gray-900">{a.body}</p>
              <p className="text-xs text-gray-500">{formatDateTime(a.createdAt)}</p>
            </li>
          ))}
        </ol>
      </section>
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
