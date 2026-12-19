import { EmailSettings } from "@/components/portal/email-settings";
import { PortalShell } from "@/components/portal/portal-shell";
import { emailChoicesOf, optOutsByToken, unsubscribeToken } from "@/lib/services/drips";
import { portalByToken } from "@/lib/services/portal";
import { saveEmailChoicesAction } from "@/app/u/[token]/actions";
import { PortalNotFound, portalMetadata } from "../portal-parts";

export const metadata = portalMetadata("Email Settings");

/** Email Settings inside the portal. */
export default async function PortalSettings({ params }: PageProps<"/portal/[token]/settings">) {
  const { token } = await params;
  const p = await portalByToken(token);
  if (!p) return <PortalNotFound />;
  const unsub = unsubscribeToken(p.customer.id, p.companyId);
  const now = await optOutsByToken(unsub);
  if (!now) return <PortalNotFound />;
  return (
    <PortalShell frame={p.frame} active="settings">
      <EmailSettings company={p.frame.company.name} values={emailChoicesOf(now.values)} action={saveEmailChoicesAction.bind(null, unsub)} />
    </PortalShell>
  );
}
