import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import { InvoiceDocument } from "@/components/invoices/invoice-document";
import { PaymentRequest } from "@/components/invoices/payment-request";
import { PortalShell } from "@/components/portal/portal-shell";
import { invoiceByToken, markInvoiceViewed } from "@/lib/services/invoices";
import { CheckoutNote } from "@/components/payments/checkout-note";
import { checkoutOutcome, payChoices, requestedCents } from "@/lib/services/online-payments";
import { portalFrameFor } from "@/lib/services/portal";
import { formatDateTime } from "@/lib/format";
import { payInvoiceAction, payOfflineAction } from "./actions";

// Bulldog customers: Bulldog's tab icon and name, not Degree's.
export const metadata: Metadata = { title: { absolute: "Invoice | Bulldog Remodel Group" }, referrer: "no-referrer", icons: iconsFor("remodel") };

/** A customer's invoice, by private link, inside their portal. Shows nothing for drafts or unknown links. */
export default async function CustomerInvoicePage({ params, searchParams }: PageProps<"/i/[token]">) {
  const { token } = await params;
  const { checkout } = await searchParams;
  let inv = await invoiceByToken(token);
  // Back from Stripe: record what was paid before showing the balance.
  const outcome = inv ? await checkoutOutcome(typeof checkout === "string" ? checkout : undefined, [inv.id]) : null;
  if (outcome?.status === "paid") inv = await invoiceByToken(token);
  if (!inv) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
        <h1 className="text-xl font-semibold">We can&apos;t find that invoice</h1>
        <p className="mt-2 text-gray-600">Check that you opened the whole link, or ask the office to send it again.</p>
      </main>
    );
  }
  await markInvoiceViewed(inv.id);
  const choices = inv.status === "sent" && inv.balanceCents > 0 ? await payChoices(inv, "invoice") : null;
  const [due, frame] = await Promise.all([choices ? requestedCents(inv) : Promise.resolve(0), portalFrameFor(inv.companyId, inv.job.customerId)]);
  const logo = inv.company.logoPath ? `/brand/logo?company=${inv.companyId}&v=${inv.company.logoVersion}` : null;
  const body = (
    <div className="space-y-4">
      {outcome && <CheckoutNote outcome={outcome} />}
      {inv.state === "paid" && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 font-medium text-emerald-900">
          Paid in full. Thank you.
        </p>
      )}
      {inv.state === "void" && (
        <p role="status" className="rounded-xl bg-gray-200 p-3 font-medium">
          This invoice was cancelled. You don&apos;t owe anything on it.
        </p>
      )}
      {choices && (choices.methods.length > 0 || choices.alt) && (
        <PaymentRequest dueCents={due || inv.balanceCents} choices={choices} pay={payInvoiceAction.bind(null, token)} offline={choices.alt ? payOfflineAction.bind(null, token) : undefined} offlineRequested={inv.offlineRequested} />
      )}
      {inv.offlineRequested && (
        <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900">
          Thanks, you told us on {formatDateTime(inv.offlineRequestedAt!)} that you&apos;ll pay another way. We&apos;ll mark this invoice paid when the payment arrives.
        </p>
      )}
      <InvoiceDocument inv={inv} base={`/i/${token}`} logo={logo} />
    </div>
  );
  if (frame) {
    return (
      <PortalShell frame={frame} active="invoices">
        {body}
      </PortalShell>
    );
  }
  return <main className="mx-auto w-full max-w-4xl p-4 sm:py-10">{body}</main>;
}
