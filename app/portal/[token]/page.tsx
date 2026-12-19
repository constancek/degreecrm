import { redirect } from "next/navigation";

/** The portal opens on My Proposals. */
export default async function PortalHome({ params }: PageProps<"/portal/[token]">) {
  const { token } = await params;
  redirect(`/portal/${token}/proposals`);
}
