import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WorkOrderView } from "@/components/jobs/work-order-view";
import { workOrderByToken } from "@/lib/services/job-extras";

export const metadata: Metadata = { title: "Work order", robots: { index: false, follow: false } };

/** The crew's private work order link. No prices, no customer name or phone, no office notes. */
export default async function CrewWorkOrderPage({ params }: PageProps<"/wo/[token]">) {
  const { token } = await params;
  const wo = await workOrderByToken(token);
  if (!wo) notFound();
  return (
    <main className="min-h-screen bg-white">
      <WorkOrderView wo={wo} fileHref={(f) => `/wo/${token}/files/${f}`} top={<span />} />
    </main>
  );
}
