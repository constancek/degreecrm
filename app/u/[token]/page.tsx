import type { Metadata } from "next";
import { iconsFor } from "@/lib/app-icons";
import { EmailSettings } from "@/components/portal/email-settings";
import { PortalShell } from "@/components/portal/portal-shell";
import { emailChoicesOf, optOutsByToken } from "@/lib/services/drips";
import { portalFrameFor } from "@/lib/services/portal";
import { saveEmailChoicesAction } from "./actions";
import { PreferencesForm } from "./form";

export const metadata: Metadata = { title: { absolute: "Email Settings" }, referrer: "no-referrer", robots: { index: false }, icons: iconsFor("remodel") };

/** The customer's own email preferences (unsubscribe link in every drip email): Email Settings in the portal frame. */
export default async function PreferencesPage({ params }: PageProps<"/u/[token]">) {
  const { token } = await params;
  const p = await optOutsByToken(token);
  if (!p) {
    return (
      <main data-theme="remodel" className="mx-auto min-h-screen max-w-md px-5 py-12">
        <h1 className="text-2xl font-semibold text-gray-900">Link not found</h1>
        <p className="mt-2 text-sm text-gray-600">This link isn&apos;t valid. Reply to the email and we&apos;ll take care of it.</p>
      </main>
    );
  }
  const frame = await portalFrameFor(p.companyId, p.customerId);
  if (frame) {
    return (
      <PortalShell frame={frame} active="settings">
        <EmailSettings company={p.companyName} values={emailChoicesOf(p.values)} action={saveEmailChoicesAction.bind(null, token)} />
      </PortalShell>
    );
  }
  return (
    <main data-theme="remodel" className="mx-auto min-h-screen max-w-md px-5 py-12">
      <h1 className="text-2xl font-semibold text-gray-900">Email and text preferences</h1>
      <p className="mt-2 text-sm text-gray-600">
        Hi {p.firstName}, choose what {p.companyName} sends you. Proposals, invoices and receipts for work you asked for still come by email.
      </p>
      <PreferencesForm token={token} values={p.values} />
    </main>
  );
}
