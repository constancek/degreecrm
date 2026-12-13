import type { Metadata } from "next";
import { loadInvite, markOpened, onboardingState } from "@/lib/services/onboarding";
import { db } from "@/lib/db";
import { formatPhone } from "@/lib/phone";
import { Wizard } from "./wizard";

export const metadata: Metadata = { title: "Contractor paperwork", referrer: "no-referrer" };

export default async function OnboardPage({ params }: PageProps<"/onboard/[token]">) {
  const { token } = await params;
  const invite = await loadInvite(token);
  if (!invite) {
    return (
      <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5">
        <h1 className="text-xl font-semibold">This link doesn&apos;t work anymore</h1>
        <p className="mt-2 text-gray-600">Links expire after 30 days or when the office sends a new one. Text or call the office and they&apos;ll send you a fresh link.</p>
      </main>
    );
  }
  await markOpened(invite.id);
  const [state, from] = await Promise.all([onboardingState(invite.worker), db.company.findUniqueOrThrow({ where: { id: invite.companyId } })]);
  return <Wizard token={token} initial={state} brand={{ name: from.name, accent: from.color, phone: formatPhone(from.phone) }} />;
}
