import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import { optOutsByToken } from "@/lib/services/drips";
import { PreferencesForm } from "./form";

export const metadata: Metadata = { title: { absolute: "Email and text preferences" }, referrer: "no-referrer", robots: { index: false }, icons: iconsFor("remodel") };

/** The customer's own email / text preferences (unsubscribe link in every drip email). */
export default async function PreferencesPage({ params }: PageProps<"/u/[token]">) {
  const { token } = await params;
  const p = await optOutsByToken(token);
  return (
    <main data-theme="remodel" className="mx-auto min-h-screen max-w-md px-5 py-12">
      {p ? (
        <>
          <h1 className="text-2xl font-semibold text-gray-900">Email and text preferences</h1>
          <p className="mt-2 text-sm text-gray-600">
            Hi {p.firstName}, choose what {p.companyName} sends you. Proposals, invoices and receipts for work you asked for still come by email.
          </p>
          <PreferencesForm token={token} values={p.values} />
        </>
      ) : (
        <>
          <h1 className="text-2xl font-semibold text-gray-900">Link not found</h1>
          <p className="mt-2 text-sm text-gray-600">This link isn&apos;t valid. Reply to the email and we&apos;ll take care of it.</p>
        </>
      )}
    </main>
  );
}
