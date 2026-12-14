import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { WorkOrderView } from "@/components/jobs/work-order-view";
import { ActionButton } from "@/components/ui/action-button";
import { CopyLink } from "@/components/ui/copy-link";
import { companyScope } from "@/lib/company-scope";
import { SendPanel as MessagePanel } from "@/components/messages/send-panel";
import { clientUrl } from "@/lib/env";
import { NotFoundError, ValidationError } from "@/lib/services/actor";
import { workOrder } from "@/lib/services/job-extras";
import { startCrewLinkAction, stopCrewLinkAction } from "@/app/(crm)/job-extras-actions";

export const metadata: Metadata = { title: "Work order" };

export default async function WorkOrderPage({ params }: PageProps<"/jobs/[id]/work-order">) {
  const { id } = await params;
  const { user } = await companyScope();
  const wo = await workOrder(user, id).catch((e) => {
    if (e instanceof NotFoundError || e instanceof ValidationError) notFound();
    throw e;
  });

  return (
    <div className="space-y-4">
      <section aria-labelledby="crew-link" className="card mx-auto mt-6 w-full max-w-3xl space-y-2 p-4 print:hidden">
        <h2 id="crew-link" className="font-semibold">
          Crew link
        </h2>
        {wo.crewToken ? (
          <>
            <p className="text-sm text-gray-600">Anyone with this link sees this work order: no prices, no customer name or phone, no job notes. Copy it, or email or text it to the crew below.</p>
            <CopyLink link={`${clientUrl()}/wo/${wo.crewToken}`} label="Crew work order link" />
            <MessagePanel actor={user} kind="work_order" id={id} noun="work order" path={`/jobs/${id}/work-order`} />
            <ActionButton ask="Turn the crew link off? The link you shared stops working." action={stopCrewLinkAction.bind(null, id)}>
              Turn link off
            </ActionButton>
          </>
        ) : (
          <>
            <p className="text-sm text-gray-600">A private link for the crew to open this work order on their phone, without prices or the customer&apos;s contact details.</p>
            <ActionButton className="btn-primary" action={startCrewLinkAction.bind(null, id)}>
              Make crew link
            </ActionButton>
          </>
        )}
      </section>
      <WorkOrderView
        wo={wo}
        fileHref={(f) => `/jobs/${wo.job.id}/files/${f}`}
        top={
          <Link href={`/jobs/${wo.job.id}`} className="text-sm text-brand hover:underline">
            ← Back to the job
          </Link>
        }
      />
    </div>
  );
}
