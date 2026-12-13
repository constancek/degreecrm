import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { NotFoundError } from "@/lib/services/actor";
import { getPurchaseOrder, jobLabel, vendorNames } from "@/lib/services/purchase-orders";
import { requireOffice } from "@/lib/session";
import { PoEditor } from "./po-editor";

export const metadata: Metadata = { title: "Purchase order" };

export default async function PurchaseOrderPage({ params }: PageProps<"/purchase-orders/[id]">) {
  const user = await requireOffice();
  const { id } = await params;
  const po = await getPurchaseOrder(user, id).catch((e) => {
    if (e instanceof NotFoundError) notFound();
    throw e;
  });
  const vendors = await vendorNames(user, po.companyId);
  return (
    <div className="mx-auto w-full max-w-6xl p-4 pb-24">
      <Link href={`/jobs/${po.jobId}`} className="text-sm text-brand hover:underline">
        ← {jobLabel(po.job)}
      </Link>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">{po.number}</h1>
      <p className="text-sm text-gray-600">{[po.job.number, po.job.property?.street, po.createdByName && `started by ${po.createdByName}`].filter(Boolean).join(" · ")}</p>
      <PoEditor
        vendors={vendors}
        po={{
          id: po.id,
          number: po.number,
          openedAt: po.updatedAt.toISOString(),
          vendor: po.vendor,
          status: po.status,
          orderedOn: po.orderedOn ?? "",
          expectedOn: po.expectedOn ?? "",
          receivedOn: po.receivedOn ?? "",
          taxCents: po.taxCents,
          deliveryCents: po.deliveryCents,
          paid: po.paid,
          paidOn: po.paidOn ?? "",
          paidMethod: po.paidMethod,
          vendorRef: po.vendorRef,
          notes: po.notes,
          items: po.items.map(({ id, description, location, qty, unit, unitCents, status }) => ({ id, description, location, qty, unit, unitCents, status })),
        }}
      />
    </div>
  );
}
