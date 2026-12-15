import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import { InvoicePaper } from "@/components/invoices/invoice-paper";
import { invoiceByToken, markInvoiceViewed } from "@/lib/services/invoices";
import { PayBox } from "@/components/payments/pay-box";
import { CheckoutNote } from "@/components/payments/checkout-note";
import { checkoutOutcome, payChoices } from "@/lib/services/online-payments";
import { PayAnotherWay } from "@/components/payments/pay-another-way";
import { formatDateTime } from "@/lib/format";
import { payInvoiceAction, payOfflineAction } from "./actions";

// Bulldog customers: Bulldog's tab icon and name, not Degree's.
export const metadata: Metadata = { title: { absolute: "Invoice | Bulldog Remodel Group" }, referrer: "no-referrer", icons: iconsFor("remodel") };

/** A customer's invoice, by private link. Shows nothing for drafts or unknown links. */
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
  return (
    <main className="mx-auto w-full max-w-2xl space-y-4 p-4 sm:py-10">
      {outcome && <CheckoutNote outcome={outcome} />}
      {inv.state === "paid" && (
        <p role="status" className="rounded-md bg-emerald-50 p-3 font-medium text-emerald-900">
          Paid in full. Thank you.
        </p>
      )}
      {inv.state === "void" && (
        <p role="status" className="rounded-md bg-gray-200 p-3 font-medium">
          This invoice was cancelled. You don&apos;t owe anything on it.
        </p>
      )}
      {choices && choices.methods.length > 0 && <PayBox title="Pay this invoice" choices={choices} action={payInvoiceAction.bind(null, token)} />}
      <InvoicePaper inv={inv} filesBase={`/i/${token}/files`} />
      {choices?.alt && !inv.offlineRequested && <PayAnotherWay label="I'll pay another way" action={payOfflineAction.bind(null, token)} />}
      {inv.offlineRequested && (
        <p role="status" className="rounded-md bg-emerald-50 p-3 text-sm text-emerald-900">
          Thanks, you told us on {formatDateTime(inv.offlineRequestedAt!)} that you&apos;ll pay another way. We&apos;ll mark this invoice paid when the payment arrives.
        </p>
      )}
      <a href={`/i/${token}/pdf`} className="btn-secondary inline-flex">
        Download PDF
      </a>
    </main>
  );
}
