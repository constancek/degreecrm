import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import { InvoicePaper } from "@/components/invoices/invoice-paper";
import { invoiceByToken, markInvoiceViewed } from "@/lib/services/invoices";

// Bulldog customers: Bulldog's tab icon and name, not Degree's.
export const metadata: Metadata = { title: { absolute: "Invoice | Bulldog Remodel Group" }, referrer: "no-referrer", icons: iconsFor("remodel") };

/** A customer's invoice, by private link. Shows nothing for drafts or unknown links. */
export default async function CustomerInvoicePage({ params }: PageProps<"/i/[token]">) {
  const { token } = await params;
  const inv = await invoiceByToken(token);
  if (!inv) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
        <h1 className="text-xl font-semibold">We can&apos;t find that invoice</h1>
        <p className="mt-2 text-gray-600">Check that you opened the whole link, or ask the office to send it again.</p>
      </main>
    );
  }
  await markInvoiceViewed(inv.id);
  return (
    <main className="mx-auto w-full max-w-2xl space-y-4 p-4 sm:py-10">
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
      <InvoicePaper inv={inv} />
      <a href={`/i/${token}/pdf`} className="btn-secondary inline-flex">
        Download PDF
      </a>
    </main>
  );
}
