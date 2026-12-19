import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import { proposalChangeOrders } from "@/lib/services/change-orders";
import { ChangeOrderCard } from "@/components/quotes/change-order-card";
import { clientQuote, customerChangeRequests, markQuoteViewed, quoteByToken } from "@/lib/services/quotes";
import { proposalBrand } from "@/lib/company-look";
import { companyLook, listCompanyDocuments } from "@/lib/services/company-look";
import { PortalShell } from "@/components/portal/portal-shell";
import { portalFrameFor } from "@/lib/services/portal";
import { ApproveOnProposal, CustomerQuote } from "./quote-client";
import { PayBox } from "@/components/payments/pay-box";
import { CheckoutNote } from "@/components/payments/checkout-note";
import { FinancingWidget } from "@/components/payments/financing-widget";
import { checkoutOutcome, depositChoices, depositInvoiceIds, quoteFinancing, quotePaysOnline } from "@/lib/services/online-payments";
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
  const [financing, payOnline, changes, look, docs, frame, requests] = await Promise.all([
    quoteFinancing(q),
    q.status === "sent" ? quotePaysOnline(q) : Promise.resolve(false),
    q.status === "accepted" ? proposalChangeOrders(q.id) : Promise.resolve([]),
    companyLook(q.companyId),
    listCompanyDocuments(q.companyId),
    portalFrameFor(q.companyId, q.job.customerId),
    customerChangeRequests(q.id),
  ]);
  const logo = q.company.logoPath ? `/brand/logo?company=${q.companyId}&v=${q.company.logoVersion}` : null;
  const brand = proposalBrand(look, logo, docs, (id) => `/q/${token}/documents/${id}`);
  const above =
    changes.length > 0 ? (
      <section aria-label="Change orders" className="space-y-5">
        {changes.map(({ token: t, c }) => (
          <ChangeOrderCard key={t} c={c} base={`/co/${t}`} approve={c.status === "sent" ? <ApproveOnProposal c={c} token={token} changeToken={t} /> : undefined} />
        ))}
      </section>
    ) : null;
  const body = (
    <div className="space-y-4">
      {outcome && <CheckoutNote outcome={outcome} />}
      {deposit?.choices && deposit.choices.methods.length > 0 && <PayBox title="Pay your deposit" choices={deposit.choices} action={payDepositAction.bind(null, token)} fixedAmount />}
      <CustomerQuote q={{ ...clientQuote(q), changeRequests: requests.map((r) => ({ id: r.id, request: r.request, status: r.status, reply: r.reply, at: r.createdAt.toISOString() })) }} token={token} brand={brand} above={above} payOnline={payOnline} financing={financing ? <FinancingWidget href={`/q/${token}/financing`} offer={financing} /> : undefined} />
    </div>
  );
  if (frame) {
    return (
      <PortalShell frame={frame} active="proposals">
        {body}
      </PortalShell>
    );
  }
  return (
    <div className="min-h-screen bg-gray-100">
      <main className="mx-auto w-full max-w-5xl p-4 sm:py-8">{body}</main>
    </div>
  );
}
