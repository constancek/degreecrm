import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import Link from "next/link";
import { CHANGE_ORDER_STATUS_LABEL } from "@/lib/quote-math";
import { formatCents } from "@/lib/money";
import { customerChangeOrders, openChangeOrders } from "@/lib/services/change-orders";
import { clientQuote, markQuoteViewed, quoteByToken } from "@/lib/services/quotes";
import { proposalBrand } from "@/lib/company-look";
import { companyLook, listCompanyDocuments } from "@/lib/services/company-look";
import { PortalMenu } from "@/components/portal/portal-menu";
import { portalMenuFor } from "@/lib/services/portal";
import { ApproveOnProposal, CustomerQuote } from "./quote-client";
import { PayBox } from "@/components/payments/pay-box";
import { CheckoutNote } from "@/components/payments/checkout-note";
import { FinancingWidget } from "@/components/payments/financing-widget";
import { checkoutOutcome, depositChoices, depositInvoiceIds, quoteFinancing } from "@/lib/services/online-payments";
import { payDepositAction } from "./actions";

// Bulldog customers: Bulldog's tab icon and name, not Degree's.
export const metadata: Metadata = { title: { absolute: "Proposal | Bulldog Remodel Group" }, referrer: "no-referrer", icons: iconsFor("remodel") };

/** A customer's proposal, by private link. Shows nothing for drafts or unknown links. */
export default async function CustomerQuotePage({ params, searchParams }: PageProps<"/q/[token]">) {
  const { token } = await params;
  const { checkout } = await searchParams;
  const q = await quoteByToken(token);
  if (!q) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
        <h1 className="text-xl font-semibold">We can&apos;t find that proposal</h1>
        <p className="mt-2 text-gray-600">Check that you opened the whole link, or ask the office to send it again.</p>
      </main>
    );
  }
  await markQuoteViewed(q.id);
  // Approve & Pay: the deposit's Pay box once approved; back from Stripe, record it first.
  const depositIds = q.status === "accepted" ? await depositInvoiceIds(q.id) : [];
  const outcome = depositIds.length ? await checkoutOutcome(typeof checkout === "string" ? checkout : undefined, depositIds) : null;
  const deposit = q.status === "accepted" ? await depositChoices(q.id) : null;
  const financing = await quoteFinancing(q);
  const changes = q.status === "accepted" ? await customerChangeOrders(q.id) : [];
  const toApprove = changes.some((c) => c.status === "sent") ? await openChangeOrders(q.id) : [];
  const accepted = changes.filter((c) => c.status === "accepted");
  const base = q.acceptedTotalCents ?? 0;
  const [look, docs] = await Promise.all([companyLook(q.companyId), listCompanyDocuments(q.companyId)]);
  const menu = q.job.customerId ? await portalMenuFor(q.companyId, q.job.customerId) : null;
  const logo = q.company.logoPath ? `/brand/logo?company=${q.companyId}&v=${q.company.logoVersion}` : null;
  const brand = proposalBrand(look, logo, docs, (id) => `/q/${token}/documents/${id}`);
  return (
    <div className="min-h-screen bg-gray-100">
      <main className="mx-auto w-full max-w-4xl space-y-4 p-4 sm:py-8">
        {menu && <PortalMenu links={menu} />}
        {outcome && <CheckoutNote outcome={outcome} />}
        {deposit?.choices && deposit.choices.methods.length > 0 && <PayBox title="Pay your deposit" choices={deposit.choices} action={payDepositAction.bind(null, token)} fixedAmount />}
        <CustomerQuote q={clientQuote(q)} token={token} brand={brand} />
        {financing && <FinancingWidget href={`/q/${token}/financing`} offer={financing} />}
        {changes.length > 0 && (
          <section aria-labelledby="co-heading" className="rounded-xl bg-white p-5 shadow-sm">
            <h2 id="co-heading" className="text-lg font-semibold">
              Change orders
            </h2>
            <ul className="mt-3 divide-y divide-gray-100">
              {changes.map((c) => {
                const waiting = toApprove.find((x) => x.token === c.token);
                return (
                <li key={c.number} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <span>
                    <Link href={`/co/${c.token}`} className="font-medium text-brand underline">
                      {c.number}
                      {c.title ? ` · ${c.title}` : ""}
                    </Link>
                    <span className="ml-2 text-gray-500">{c.status === "sent" ? "Waiting for your approval" : CHANGE_ORDER_STATUS_LABEL[c.status]}</span>
                  </span>
                  <span className="flex items-center gap-3 tabular-nums">
                    {formatCents(c.totalCents, { cents: true })}
                    {waiting && <ApproveOnProposal c={waiting.c} token={token} changeToken={c.token} />}
                  </span>
                </li>
                );
              })}
            </ul>
            {accepted.length > 0 && (
              <dl className="mt-3 space-y-1 border-t border-gray-200 pt-3 text-sm">
                <div className="flex justify-between">
                  <dt>Approved proposal</dt>
                  <dd className="tabular-nums">{formatCents(base, { cents: true })}</dd>
                </div>
                <div className="flex justify-between">
                  <dt>Approved changes</dt>
                  <dd className="tabular-nums">{formatCents(accepted.reduce((s, c) => s + c.totalCents, 0), { cents: true })}</dd>
                </div>
                <div className="flex justify-between font-semibold" data-testid="project-total">
                  <dt>Project total</dt>
                  <dd className="tabular-nums">{formatCents(base + accepted.reduce((s, c) => s + c.totalCents, 0), { cents: true })}</dd>
                </div>
              </dl>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
